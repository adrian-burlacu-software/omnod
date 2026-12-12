// Watch the changes (E02-REQ-01..04, INV-7): the open project's files whose working copy differs
// from git's staged copy, whoever changed them. Polled, not watched: a recursive fs.watch blocks
// for about 2 s over node_modules on the phone, and polling catches every writer.
// Read-only: `git status`, `git diff --numstat`, `git ls-files` and `git cat-file`, never a command
// that writes (the nods' writes live in nod.ts), with one exception: a change card's snapshot
// (story 2.4) writes its working text into git's object store (`hash-object -w`): an object only,
// never a ref, the index or the working tree.
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createReadStream, promises as fsp } from 'node:fs'
import { join, sep } from 'node:path'
import { gitBuffer, gitPrefix, gitWrite, indexEntry, isOid, pathInside, splitNul, vetSnapshot, type ChangeSnapshot, type IndexEntry } from './git'
import { hub, type HubPeer } from './hub'
import { nameOrder, treeOrder } from '../../shared/order'

export const POLL_MS = 1500
/** Bigger files, and files with a NUL byte, are listed without a diff. */
export const MAX_DIFF_BYTES = 512 * 1024

/** `added`: a new file git does not track yet. `deleted`: the working file is gone. */
export type ChangeStatus = 'modified' | 'added' | 'deleted'

export interface ChangedFile {
  path: string
  status: ChangeStatus
  add: number
  del: number
  /** binary or over MAX_DIFF_BYTES: no counts, no diff */
  binary?: true
  /** it changed at the last poll */
  changing?: true
  /** the user's own hand edit that could not be staged on its own (story 3.3): tagged "yours" */
  yours?: true
}

/**
 * What the phone's Changes sheet shows. `repo: false`: the project is not in a git repository.
 * `tooMany`: git's status was over the cap (GIT_MAX_OUTPUT), so nothing is listed.
 */
export interface ChangesState { repo: boolean, files: ChangedFile[], tooMany?: true }

export interface DiffMessage {
  t: 'diff'
  path: string
  status: ChangeStatus | 'clean'
  /** git's staged copy ('' for a new file); null with `binary` */
  staged: string | null
  /** the working file; null when it is deleted, or with `binary` */
  working: string | null
  binary?: true
  /** no diff to show, and why ("Not a git repository") */
  note?: string
  /**
   * INV-4: what the phone was shown, echoed back with every nod: the index entry (`mode:oid`, or
   * `none`) and the working file (see hashWorking). Absent with `note`.
   */
  stagedHash?: string
  workingHash?: string
  /** a change card's moment (story 2.4): read-only history, never nodded, never resent */
  then?: true
  /** with `then`: the moment's ids, echoed so the phone shows only the moment it asked for */
  at?: ChangeSnapshot
  /** with `then`: the moment is the same as now (index entry and working file), so the phone opens the live diff */
  current?: true
}


/** One scanned file with its signature: status, counts, size and mtime. */
export interface ScannedFile extends ChangedFile {
  sig: string
  /** Listed by git's status but missing from its counts: the index moved between the two runs. */
  uncounted?: true
}

/** A listed file whose signature has not changed since the previous poll (the 'stable' event). */
export type StableFile = ScannedFile

/** `error`: it exists (or may) but could not be read now, for example EMFILE. */
type Read = { kind: 'text', text: string, size: number, buf: Buffer, mode: number } | { kind: 'binary' } | { kind: 'missing' } | { kind: 'error' }

const gone = (e: unknown) => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException)?.code ?? '')
/** Reads that run at once in one scan: many new files must not exhaust file handles. */
const READ_LIMIT = 8

async function mapLimit<T, R>(list: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length)
  let next = 0
  const worker = async () => { while (next < list.length) { const i = next++; out[i] = await fn(list[i]!) } }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker))
  return out
}

const isText = (b: Buffer) => b.length <= MAX_DIFF_BYTES && !b.includes(0)
const decode = (b: Buffer) => b.toString('utf8')

/** Lines as git's numstat counts them: every newline, plus a last line without one. */
export function countLines(text: string): number {
  if (!text) return 0
  let n = 0
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) n++
  return text.endsWith('\n') ? n : n + 1
}

async function realRoot(root: string): Promise<string | null> {
  try { return await fsp.realpath(root) } catch { return null }
}

/**
 * Reads a working file for a diff: only a regular file (not a link) whose realpath stays inside the
 * project, at most MAX_DIFF_BYTES, without NUL bytes. Anything else that exists reads as binary.
 * `follow`: a link inside the project reads as its target (the file view, story 3.1).
 */
export async function readWorking(root: string, rel: string, o: { follow?: boolean } = {}): Promise<Read> {
  if (!pathInside(rel)) return { kind: 'missing' }
  const base = await realRoot(root)
  if (!base) return { kind: 'missing' }
  const full = join(base, rel)
  let st
  try { st = await (o.follow ? fsp.stat : fsp.lstat)(full) } catch (e) { return gone(e) ? { kind: 'missing' } : { kind: 'error' } }
  if (!st.isFile()) return { kind: 'binary' }
  try {
    const real = await fsp.realpath(full)
    if (!real.startsWith(base.endsWith(sep) ? base : base + sep)) return { kind: 'missing' }
  } catch (e) { return gone(e) ? { kind: 'missing' } : { kind: 'error' } }
  if (st.size > MAX_DIFF_BYTES) return { kind: 'binary' }
  let buf: Buffer
  try {
    const fh = await fsp.open(full, 'r')
    try {
      const b = Buffer.alloc(MAX_DIFF_BYTES + 1)
      const { bytesRead } = await fh.read(b, 0, b.length, 0)
      buf = b.subarray(0, bytesRead)
    } finally {
      await fh.close()
    }
  } catch (e) { return gone(e) ? { kind: 'missing' } : { kind: 'error' } }
  return isText(buf) ? { kind: 'text', text: decode(buf), size: buf.length, buf, mode: st.mode } : { kind: 'binary' }
}

export const sha1 = (b: Buffer | string) => createHash('sha1').update(b).digest('hex')

/** The hash of a regular working file's bytes and its executable bit. */
export const hashFileBytes = (buf: Buffer, mode: number) => `${mode & 0o111 ? 'x' : 'f'}:${sha1(buf)}`

/** The hash of an index entry: its mode and blob id, `none` without one, `conflict` while unmerged. */
export const hashEntry = (e: IndexEntry | null) => (!e ? 'none' : e.conflict ? 'conflict' : `${e.mode}:${e.oid}`)

/**
 * The hash of the working file as it is now (INV-4): `none` when it is gone, a link's target, a
 * regular file's bytes (streamed, any size) and executable bit. Null when it cannot be read now.
 */
export async function hashWorking(root: string, rel: string): Promise<string | null> {
  if (!pathInside(rel)) return null
  const full = join(root, rel)
  let st
  try { st = await fsp.lstat(full) } catch (e) { return gone(e) ? 'none' : null }
  try {
    if (st.isSymbolicLink()) return `l:${sha1(await fsp.readlink(full))}`
    if (!st.isFile()) return `o:${st.mode}`
    const h = createHash('sha1')
    await new Promise<void>((res, rej) => {
      createReadStream(full).on('data', d => h.update(d)).on('end', () => res()).on('error', rej)
    })
    return `${st.mode & 0o111 ? 'x' : 'f'}:${h.digest('hex')}`
  } catch (e) { return gone(e) ? 'none' : null }
}

async function statSig(root: string, rel: string): Promise<string> {
  try {
    const st = await fsp.lstat(join(root, rel))
    return `${st.size}:${st.mtimeMs}`
  } catch {
    return 'gone'
  }
}

/**
 * One scan: the files whose working copy differs from the index, untracked ones included and
 * ignored ones not, relative to the project. Null when git failed (not a repo, or the repo is gone);
 * 'too-many' when git's status is over `maxBytes` (GIT_MAX_OUTPUT), say an unignored node_modules.
 * `prefix` is the project's path in its repo (see gitPrefix).
 */
export async function scanChanges(root: string, prefix: string, o: { maxBytes?: number } = {}): Promise<ScannedFile[] | null | 'too-many'> {
  // The status and the counts are two git runs; a `git add` or commit landing between them lists
  // files with no counts, which once froze a burst of empty change cards. Such a scan is redone
  // (so the list rarely shows them), and a file still without counts is marked `uncounted`: the
  // watcher never takes it as a change (no card) until a poll has its counts. Timing alone can
  // never close this, so the mark is what does; the retry only saves a flicker.
  for (let tries = 1; ; tries++) {
    const r = await scanOnce(root, prefix, o, tries < 3)
    if (r !== 'unstable') return r
  }
}

const STATUS_ARGS = ['status', '--porcelain', '-z', '--untracked-files=all', '--no-renames', '--', '.']

async function scanOnce(root: string, prefix: string, o: { maxBytes?: number }, check: boolean): Promise<ScannedFile[] | null | 'too-many' | 'unstable'> {
  const status = await gitBuffer(root, STATUS_ARGS, { maxBytes: o.maxBytes })
  if (status === 'too-big') return 'too-many'
  if (status === null) return null
  const rel = (p: string) => {
    if (prefix) {
      if (!p.startsWith(prefix)) return null
      p = p.slice(prefix.length)
    }
    return p.endsWith('/') || !pathInside(p) ? null : p
  }
  const found: { path: string, status: ChangeStatus }[] = []
  for (const e of splitNul(decode(status))) {
    const x = e[0], y = e[1]
    const p = rel(e.slice(3))
    if (!p) continue
    if (x === '?' && y === '?') found.push({ path: p, status: 'added' })
    // A blank second column: the working file matches the index (staged or clean). `!` is ignored.
    else if (y !== ' ' && y !== '!') found.push({ path: p, status: y === 'D' ? 'deleted' : 'modified' })
  }
  const counts = new Map<string, { add: number, del: number } | 'binary'>()
  if (found.some(f => f.status !== 'added')) {
    const out = await gitBuffer(root, ['diff', '--numstat', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--', '.'])
    if (out === 'too-big') return 'too-many'
    if (out === null) return null
    for (const rec of splitNul(decode(out))) {
      const m = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(rec)
      if (!m) continue
      const p = rel(m[3]!)
      if (!p) continue
      counts.set(p, m[1] === '-' ? 'binary' : { add: Number(m[1]), del: Number(m[2]) })
    }
    // A changed file the counts do not know: mode-only or unmerged, or the index moved meanwhile.
    if (check && found.some(f => f.status !== 'added' && !counts.has(f.path))) {
      const again = await gitBuffer(root, STATUS_ARGS, { maxBytes: o.maxBytes })
      if (again !== 'too-big' && again !== null && !again.equals(status)) return 'unstable'
    }
  }
  const files = await mapLimit(found, READ_LIMIT, async (f): Promise<ScannedFile | null> => {
    let c: { add: number, del: number } | 'binary'
    if (f.status === 'added') {
      const r = await readWorking(root, f.path)
      // A nested repository's folder or a file gone since the status: not listed.
      if (r.kind === 'missing') return null
      // INV-7: a file that could not be read now stays listed, its counts unknown (0) until next time.
      c = r.kind === 'text' ? { add: countLines(r.text), del: 0 } : r.kind === 'error' ? { add: 0, del: 0 } : 'binary'
    } else {
      // Mode-only changes have a numstat line (0, 0); unmerged files and a moved index do not.
      c = counts.get(f.path) ?? { add: 0, del: 0 }
    }
    const uncounted = f.status !== 'added' && !counts.has(f.path)
    const file: ScannedFile = c === 'binary'
      ? { path: f.path, status: f.status, add: 0, del: 0, binary: true, sig: '' }
      : { path: f.path, status: f.status, add: c.add, del: c.del, sig: '' }
    file.sig = `${f.status}|${file.add}|${file.del}|${await statSig(root, f.path)}`
    if (uncounted) file.uncounted = true
    return file
  })
  return files.filter((f): f is ScannedFile => f !== null)
}

/**
 * The staged blob's text of an index entry: '' without one, 'binary' when it is not text or too
 * big, null when git failed. Read by blob id, so it is exactly the entry that was hashed.
 */
export async function readStaged(root: string, entry: IndexEntry | null): Promise<{ text: string, buf: Buffer } | 'binary' | null> {
  if (!entry) return { text: '', buf: Buffer.alloc(0) }
  if (entry.conflict || entry.mode === '160000' || entry.mode === '120000') return 'binary'
  const out = await gitBuffer(root, ['cat-file', 'blob', entry.oid], { maxBytes: MAX_DIFF_BYTES })
  if (out === 'too-big') return 'binary'
  if (out === null) return null
  return isText(out) ? { text: decode(out), buf: out } : 'binary'
}

/**
 * The staged and working copies of one project file, for the phone to diff (E02-REQ-03/04), with
 * the hashes of both (INV-4). `prefix` is kept for callers; paths are relative to the project.
 */
export async function readDiff(root: string, _prefix: string, rel: string, status: ChangeStatus | 'clean'): Promise<DiffMessage> {
  const msg = (o: Partial<DiffMessage>): DiffMessage => ({ t: 'diff', path: rel, status, staged: null, working: null, ...o })
  const entry = await indexEntry(root, rel)
  const working = await readWorking(root, rel)
  if (working.kind === 'error' || entry === undefined) return msg({ binary: true })
  const stagedHash = hashEntry(entry)
  const workingHash = working.kind === 'text' ? hashFileBytes(working.buf, working.mode) : working.kind === 'missing' ? 'none' : await hashWorking(root, rel)
  const hashes = workingHash === null ? {} : { stagedHash, workingHash }
  if (working.kind === 'binary') return msg({ binary: true, ...hashes })
  const staged = await readStaged(root, entry)
  if (staged === 'binary') return msg({ binary: true, ...hashes })
  return msg({ staged: staged?.text ?? '', working: working.kind === 'text' ? working.text : null, ...hashes })
}

/** The counts a change card froze: what its snapshot must show exactly (INV-7). */
export interface CardCounts { add: number, del: number, added?: boolean }

/**
 * Story 2.4: a change card's snapshot. The staged id is the index entry's blob (already in the
 * object store: nothing written); the working text is written as a blob with
 * `hash-object -w --path=<p> --stdin` (an object only: no ref, no index or working-tree change).
 * Skipped (null) for a binary, over-512-KB or unreadable working file, a link, a submodule and an
 * unmerged entry. A deleted file has no working id, a new one no staged id.
 * INV-7: the two texts' own +/− (counted as the poll counts: numstat, or lines for a new or deleted
 * file) must equal the card's frozen counts; otherwise null, and the card opens the current diff.
 * Callers rule out paths with a clean filter first (see filteredPaths).
 */
export async function snapshotChange(root: string, rel: string, counts: CardCounts): Promise<ChangeSnapshot | null> {
  if (!pathInside(rel)) return null
  const entry = await indexEntry(root, rel)
  if (entry === undefined) return null
  if (entry && (entry.conflict || entry.mode === '160000' || entry.mode === '120000' || !isOid(entry.oid))) return null
  const working = await readWorking(root, rel)
  if (working.kind === 'error' || working.kind === 'binary') return null
  const snap: ChangeSnapshot = {}
  if (entry) snap.staged = entry.oid
  let add: number, del: number
  if (working.kind === 'text') {
    const r = await gitWrite(root, ['hash-object', '-w', `--path=${rel}`, '--stdin'], { input: working.buf })
    const oid = r.stdout.trim()
    if (r.code !== 0 || !isOid(oid)) return null
    snap.working = oid
    if (!entry) { add = countLines(working.text); del = 0 }
    else {
      const out = await gitBuffer(root, ['diff', '--numstat', '--no-renames', '--no-ext-diff', '--no-textconv', entry.oid, oid])
      if (out === null || out === 'too-big') return null
      const m = /^(-|\d+)\t(-|\d+)\t/.exec(decode(out))
      if (m && m[1] === '-') return null
      add = m ? Number(m[1]) : 0
      del = m ? Number(m[2]) : 0
    }
  } else {
    if (!entry) return null
    const staged = await readStaged(root, entry)
    if (!staged || staged === 'binary') return null
    add = 0
    del = countLines(staged.text)
  }
  if (add !== counts.add || del !== counts.del) return null
  return snap
}

/**
 * The paths (of `paths`) with a `filter` attribute set: `hash-object --path` would run their clean
 * filter (git-lfs and the like, external programs), so they get no snapshot. One `check-attr` call;
 * when it fails, every path counts as filtered.
 */
export async function filteredPaths(root: string, paths: string[]): Promise<Set<string>> {
  const all = new Set(paths)
  if (!paths.length) return all
  const out = await gitBuffer(root, ['check-attr', '-z', 'filter', '--', ...paths], { maxBytes: 1024 * 1024 })
  if (out === null || out === 'too-big') return all
  const f = decode(out).split('\0')
  const set = new Set<string>()
  const seen = new Set<string>()
  for (let i = 0; i + 2 < f.length; i += 3) {
    seen.add(f[i]!)
    if (f[i + 2] !== 'unspecified' && f[i + 2] !== 'unset') set.add(f[i]!)
  }
  for (const p of paths) if (!seen.has(p)) set.add(p)
  return set
}

/** Story 2.4: the snapshots of a freeze's cards, in order: one filter check, a few files at a time. */
export async function snapshotChanges(root: string, cards: { path: string, counts: CardCounts }[]): Promise<(ChangeSnapshot | null)[]> {
  const ok = cards.filter(c => pathInside(c.path))
  const filtered = await filteredPaths(root, [...new Set(ok.map(c => c.path))])
  return mapLimit(cards, SNAPSHOT_LIMIT, c => (pathInside(c.path) && !filtered.has(c.path) ? snapshotChange(root, c.path, c.counts).catch(() => null) : Promise.resolve(null)))
}

/** Snapshots taken at once in one freeze. */
const SNAPSHOT_LIMIT = 3

/** A blob's text by id: 'binary' when it is not text or too big, 'missing' when git has no such blob. */
async function readBlob(root: string, oid: string): Promise<string | 'binary' | 'missing'> {
  const out = await gitBuffer(root, ['cat-file', 'blob', oid], { maxBytes: MAX_DIFF_BYTES })
  if (out === 'too-big') return 'binary'
  if (out === null) return 'missing'
  return isText(out) ? decode(out) : 'binary'
}

export const GONE_VERSION = 'This version is no longer available'

/**
 * Story 2.4: the diff a change card counted, read from its two objects with `git cat-file blob`
 * in the card's own project. Read-only history: no hashes, so it can never be nodded. A pruned
 * object reads GONE_VERSION. The ids are vetted again here, before any git call.
 */
export async function readThenDiff(root: string | null, rel: string, at: unknown): Promise<DiffMessage> {
  const snap = vetSnapshot(at)
  const status: DiffMessage['status'] = !snap?.staged ? 'added' : !snap.working ? 'deleted' : 'modified'
  const msg = (o: Partial<DiffMessage>): DiffMessage => ({ t: 'diff', path: rel, status, staged: null, working: null, then: true, ...(snap ? { at: snap } : {}), ...o })
  if (!root) return msg({ note: 'Pick a project first.' })
  if (!pathInside(rel)) return msg({ note: 'That file is outside the project.' })
  if (!snap) return msg({ note: GONE_VERSION })
  if (await gitPrefix(root) === null) return msg({ note: 'Not a git repository' })
  const staged = snap.staged ? await readBlob(root, snap.staged) : ''
  const working = snap.working ? await readBlob(root, snap.working) : null
  if (staged === 'missing' || working === 'missing') return msg({ note: GONE_VERSION })
  const now = await sameAsNow(root, rel, snap).catch(() => false) ? { current: true as const } : {}
  if (staged === 'binary' || working === 'binary') return msg({ binary: true, ...now })
  return msg({ staged, working, ...now })
}

/**
 * The user, 2026-12-12: a change card whose moment is the same as now opens the live diff, with its
 * nod bar. Same as now: the moment's staged id is the index entry's blob (both absent for an
 * untracked file), and its working id is the working file's blob (`hash-object --path=<p> --stdin`,
 * without -w: nothing is written; both absent when the file is gone). Anything unsure is not the same.
 */
export async function sameAsNow(root: string, rel: string, snap: ChangeSnapshot): Promise<boolean> {
  // An unresolvable root reads every file as missing: that is not "deleted now".
  if (!pathInside(rel) || !(await realRoot(root))) return false
  const entry = await indexEntry(root, rel)
  if (entry === undefined || entry?.conflict) return false
  if ((entry?.oid || undefined) !== (snap.staged || undefined)) return false
  const working = await readWorking(root, rel)
  if (working.kind === 'missing') return !snap.working
  if (working.kind !== 'text' || !snap.working) return false
  // A clean filter is an external program: such files never had snapshots, and are not hashed here.
  if ((await filteredPaths(root, [rel])).has(rel)) return false
  const r = await gitWrite(root, ['hash-object', `--path=${rel}`, '--stdin'], { input: working.buf })
  return r.code === 0 && r.stdout.trim() === snap.working
}

interface Sink {
  readonly size: number
  broadcast: (msg: unknown) => void
  send: (peer: HubPeer, msg: unknown) => void
}

/**
 * Polls the open project every POLL_MS while a phone is connected and a project is open, skipping
 * a tick while the previous one still runs. Broadcasts `changes` when the list changed, sends each
 * subscribed phone its `diff` when that file changed, and emits 'fresh' with the paths that changed
 * since the last poll (never on the first poll of a project: that one is the baseline).
 */
export class ChangeWatcher extends EventEmitter {
  private root: string | null = null
  /** undefined: not asked yet; null: not a git repo */
  private prefix: string | null | undefined = undefined
  private timer: ReturnType<typeof setInterval> | null = null
  private running: Promise<void> | null = null
  private state: ChangesState | null = null
  private sigs = new Map<string, string>()
  private baseline = true
  /** `pending`: the first read is still on its way; polls leave it alone so nothing is sent twice. */
  private subs = new Map<string, { peer: HubPeer, path: string, sig: string | null, pending: boolean }>()
  /** Paths Omnod itself is writing (a nod, an undo), with a count: polls do not report them as fresh. */
  private held = new Map<string, number>()
  /**
   * Hand edits saved but not staged (story 3.3), by path, with the file's signature once a poll has
   * seen it (null until then). The tag goes when the file is nodded, changes again, or leaves the list.
   */
  private yours = new Map<string, string | null>()
  /** The cap on git's status output; over it the list is `tooMany`. A knob for the tests. */
  statusMaxBytes: number | undefined = undefined
  /** Runs after every poll with the project polled: the file view's live resend (tree.ts). */
  afterPoll: ((root: string) => Promise<void>) | null = null

  constructor(private sink: Sink, private interval = POLL_MS) { super() }

  /** The open project's folder, or null. */
  get openRoot(): string | null { return this.root }

  /** The open project and its path in the repo; null without a project or outside git. */
  async project(): Promise<{ root: string, prefix: string } | null> {
    const root = this.root
    if (!root) return null
    const prefix = await this.ensurePrefix(root)
    return prefix === null || this.root !== root ? null : { root, prefix }
  }

  /**
   * After a nod or an undo: polls now rather than in up to POLL_MS, and sends every phone showing
   * one of `paths` its diff again even when nothing seems to have changed (a stale refusal).
   * `quiet`: Omnod wrote these files itself, so they get no change card and no live dot.
   */
  async refresh(paths: string[], o: { quiet?: boolean } = {}) {
    if (o.quiet) this.hold(paths)
    try {
      if (this.running) await this.running.catch(() => {})
      for (const sub of this.subs.values()) if (paths.includes(sub.path) && !sub.pending) sub.sig = null
      await this.tick()
    } finally {
      if (o.quiet) this.release(paths)
    }
  }

  /** Omnod is about to write these files: until release, polls list them but never as fresh. */
  hold(paths: string[]) { for (const p of paths) this.held.set(p, (this.held.get(p) ?? 0) + 1) }

  release(paths: string[]) {
    for (const p of paths) {
      const n = (this.held.get(p) ?? 0) - 1
      if (n > 0) this.held.set(p, n)
      else this.held.delete(p)
    }
  }

  /** Tags `path` as the user's own unstaged edit (on), or drops the tag (off). */
  setYours(path: string, on: boolean) {
    if (on) this.yours.set(path, null)
    else this.yours.delete(path)
  }

  /** The last list sent, for the hello; null until the first poll of this project. */
  snapshot(): ChangesState | null { return this.state }

  get watching() { return this.timer !== null }

  /** The open project changed (null: none). Diffs of the old one are dropped. */
  setRoot(root: string | null) {
    if (root === this.root) { this.sync(); return }
    this.root = root
    this.prefix = undefined
    this.state = null
    this.sigs.clear()
    this.baseline = true
    this.subs.clear()
    this.yours.clear()
    this.emit('root', root)
    this.sync()
  }

  /** Starts or stops polling: only while a phone is connected and a project is open. */
  sync() {
    const want = !!this.root && this.sink.size > 0
    if (want && !this.timer) {
      this.timer = setInterval(() => { void this.tick() }, this.interval)
      this.timer.unref?.()
      void this.tick()
    } else if (!want && this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** A phone opened a diff: it gets the file now and again whenever it changes. */
  async subscribe(peer: HubPeer, path: unknown) {
    if (typeof path !== 'string' || path.length > 4096 || !pathInside(path)) {
      this.sink.send(peer, { t: 'error', message: 'That file is outside the project.' })
      return
    }
    const sub = { peer, path, sig: null as string | null, pending: true }
    this.subs.set(peer.id, sub)
    const note = (text: string) => ({ t: 'diff', path, status: 'clean', staged: null, working: null, note: text } satisfies DiffMessage)
    const root = this.root
    // Never silence: the phone would show "Loading…" for good.
    if (!root) { sub.pending = false; this.sink.send(peer, note('Pick a project first.')); return }
    const prefix = await this.ensurePrefix(root)
    if (this.subs.get(peer.id) !== sub || this.root !== root) return
    if (prefix === null) { sub.pending = false; this.sink.send(peer, note('Not a git repository')); return }
    const sig = await this.sigOf(root, path)
    const msg = await readDiff(root, prefix, path, this.statusOf(path))
    if (this.subs.get(peer.id) !== sub || this.root !== root) return
    sub.sig = sig
    sub.pending = false
    this.sink.send(peer, msg)
  }

  unsubscribe(peerId: string) { this.subs.delete(peerId) }

  /** Story 2.4: the snapshots of a freeze's cards in the open project; nulls outside git. */
  async snapshotsOf(cards: { path: string, counts: CardCounts }[]): Promise<(ChangeSnapshot | null)[]> {
    const root = this.root
    if (!root || !this.state?.repo) return cards.map(() => null)
    return snapshotChanges(root, cards)
  }

  private statusOf(path: string): ChangeStatus | 'clean' {
    return this.state?.files.find(f => f.path === path)?.status ?? 'clean'
  }

  private async sigOf(root: string, path: string) {
    return this.sigs.get(path) ?? `clean|${await statSig(root, path)}`
  }

  private async ensurePrefix(root: string) {
    if (this.prefix === undefined || this.prefix === null) {
      const p = await gitPrefix(root)
      if (this.root === root) this.prefix = p
      return p
    }
    return this.prefix
  }

  /** One poll. Resolves when done; a tick while one runs waits for that one instead. */
  tick(): Promise<void> {
    if (this.running) return this.running
    this.running = this.poll().then(() => this.runAfterPoll()).finally(() => { this.running = null })
    return this.running
  }

  private async runAfterPoll() {
    const root = this.root
    if (!root || !this.afterPoll) return
    try { await this.afterPoll(root) } catch { /* the next poll tries again */ }
  }

  private async poll() {
    const root = this.root
    if (!root) return
    const prefix = await this.ensurePrefix(root)
    if (this.root !== root) return
    if (prefix === null) {
      this.publish({ repo: false, files: [] })
      return
    }
    const scanned = await scanChanges(root, prefix, { maxBytes: this.statusMaxBytes })
    if (this.root !== root) return
    if (scanned === 'too-many') {
      // Nothing to list; once the list fits again it is a fresh baseline, not a flood of change cards.
      this.sigs.clear()
      this.baseline = true
      this.publish({ repo: true, files: [], tooMany: true })
      await this.refreshDiffs(root, prefix)
      return
    }
    if (!scanned) {
      // Not a repo any more (or git failed): ask again next time.
      this.prefix = undefined
      if (await gitPrefix(root) === null && this.root === root) this.publish({ repo: false, files: [] })
      return
    }
    const fresh: string[] = []
    const stable: StableFile[] = []
    const next = new Map<string, string>()
    const files: ChangedFile[] = scanned.map(({ sig, uncounted, ...f }) => {
      // Counts unknown this poll: compared again at the next one, never a change by itself.
      if (uncounted) {
        const was = this.sigs.get(f.path)
        if (was !== undefined) next.set(f.path, was)
        if (this.yours.get(f.path)) f.yours = true
        return f
      }
      next.set(f.path, sig)
      if (!this.baseline && this.sigs.get(f.path) !== sig && !this.held.has(f.path)) {
        fresh.push(f.path)
        f.changing = true
      } else if (!this.baseline && this.sigs.get(f.path) === sig) {
        stable.push({ ...f, sig })
      }
      if (this.yours.has(f.path)) {
        const seen = this.yours.get(f.path)
        // First seen while Omnod holds its own write: that signature is the user's save.
        if (seen === null || seen === undefined) { if (this.held.has(f.path)) this.yours.set(f.path, sig) }
        else if (seen !== sig && !this.held.has(f.path)) this.yours.delete(f.path)
        if (this.yours.has(f.path)) f.yours = true
      }
      return f
    })
    // A tagged file no longer listed (accepted, committed, put back) loses its tag.
    for (const p of [...this.yours.keys()]) if (!next.has(p) && !this.held.has(p)) this.yours.delete(p)
    this.sigs = next
    this.baseline = false
    files.sort((x, y) => treeOrder(x.path, y.path))
    this.publish({ repo: true, files })
    if (fresh.length) this.emit('fresh', fresh)
    // Story 2.4: files unchanged since the previous poll, for live change cards' snapshots.
    if (stable.length) this.emit('stable', stable)
    await this.refreshDiffs(root, prefix)
  }

  private publish(s: ChangesState) {
    if (this.state && JSON.stringify(this.state) === JSON.stringify(s)) return
    this.state = s
    this.sink.broadcast({ t: 'changes', ...s })
    this.emit('list', s.files)
  }

  private async refreshDiffs(root: string, prefix: string) {
    if (!this.state?.repo) return
    for (const sub of [...this.subs.values()]) {
      const sig = await this.sigOf(root, sub.path)
      if (sub.pending || sig === sub.sig) continue
      const msg = await readDiff(root, prefix, sub.path, this.statusOf(sub.path))
      if (this.subs.get(sub.peer.id) !== sub || this.root !== root) continue
      sub.sig = sig
      this.sink.send(sub.peer, msg)
    }
  }
}

/** The one watcher of the alpha: the current project's, for every connected phone. */
export const changeWatcher = new ChangeWatcher(hub)

/** Project-tree order (shared with the phone's find box, which breaks its ties with it). */
export { nameOrder, treeOrder }
