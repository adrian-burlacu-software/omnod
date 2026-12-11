// Watch the changes (E02-REQ-01..04, INV-7): the open project's files whose working copy differs
// from git's staged copy, whoever changed them. Polled, not watched: a recursive fs.watch blocks
// for about 2 s over node_modules on the phone, and polling catches every writer.
// Read-only: `git status`, `git diff --numstat` and `git show :0:<path>`, never a command that writes.
import { EventEmitter } from 'node:events'
import { promises as fsp } from 'node:fs'
import { join, sep } from 'node:path'
import { gitBuffer, gitPrefix, pathInside, splitNul } from './git'
import { hub, type HubPeer } from './hub'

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
}

/** What the phone's Changes sheet shows. `repo: false`: the project is not in a git repository. */
export interface ChangesState { repo: boolean, files: ChangedFile[] }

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
}

/** One scanned file with its signature: status, counts, size and mtime. */
export interface ScannedFile extends ChangedFile { sig: string }

/** `error`: it exists (or may) but could not be read now, for example EMFILE. */
type Read = { kind: 'text', text: string, size: number } | { kind: 'binary' } | { kind: 'missing' } | { kind: 'error' }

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
 */
export async function readWorking(root: string, rel: string): Promise<Read> {
  if (!pathInside(rel)) return { kind: 'missing' }
  const base = await realRoot(root)
  if (!base) return { kind: 'missing' }
  const full = join(base, rel)
  let st
  try { st = await fsp.lstat(full) } catch (e) { return gone(e) ? { kind: 'missing' } : { kind: 'error' } }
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
  return isText(buf) ? { kind: 'text', text: decode(buf), size: buf.length } : { kind: 'binary' }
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
 * ignored ones not, relative to the project. Null when git failed (not a repo, or the repo is gone).
 * `prefix` is the project's path in its repo (see gitPrefix).
 */
export async function scanChanges(root: string, prefix: string): Promise<ScannedFile[] | null> {
  const status = await gitBuffer(root, ['status', '--porcelain', '-z', '--untracked-files=all', '--no-renames', '--', '.'])
  if (status === null || status === 'too-big') return null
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
    if (out === null || out === 'too-big') return null
    for (const rec of splitNul(decode(out))) {
      const m = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(rec)
      if (!m) continue
      const p = rel(m[3]!)
      if (!p) continue
      counts.set(p, m[1] === '-' ? 'binary' : { add: Number(m[1]), del: Number(m[2]) })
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
      // Mode-only and unmerged changes may have no numstat line.
      c = counts.get(f.path) ?? { add: 0, del: 0 }
    }
    const file: ScannedFile = c === 'binary'
      ? { path: f.path, status: f.status, add: 0, del: 0, binary: true, sig: '' }
      : { path: f.path, status: f.status, add: c.add, del: c.del, sig: '' }
    file.sig = `${f.status}|${file.add}|${file.del}|${await statSig(root, f.path)}`
    return file
  })
  return files.filter((f): f is ScannedFile => f !== null)
}

/** The staged and working copies of one project file, for the phone to diff (E02-REQ-03/04). */
export async function readDiff(root: string, prefix: string, rel: string, status: ChangeStatus | 'clean'): Promise<DiffMessage> {
  const msg = (o: Partial<DiffMessage>): DiffMessage => ({ t: 'diff', path: rel, status, staged: null, working: null, ...o })
  const working = await readWorking(root, rel)
  if (working.kind === 'binary' || working.kind === 'error') return msg({ binary: true })
  let staged = ''
  if (status !== 'added') {
    // `:0:` names the index entry; the path after it is always a path, never a revision.
    const out = await gitBuffer(root, ['show', '--no-textconv', `:0:${prefix}${rel}`], { maxBytes: MAX_DIFF_BYTES })
    if (out === 'too-big') return msg({ binary: true })
    if (out) {
      if (!isText(out)) return msg({ binary: true })
      staged = decode(out)
    }
  }
  return msg({ staged, working: working.kind === 'text' ? working.text : null })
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

  constructor(private sink: Sink, private interval = POLL_MS) { super() }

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
    this.running = this.poll().finally(() => { this.running = null })
    return this.running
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
    const scanned = await scanChanges(root, prefix)
    if (this.root !== root) return
    if (!scanned) {
      // Not a repo any more (or git failed): ask again next time.
      this.prefix = undefined
      if (await gitPrefix(root) === null && this.root === root) this.publish({ repo: false, files: [] })
      return
    }
    const fresh: string[] = []
    const next = new Map<string, string>()
    const files: ChangedFile[] = scanned.map(({ sig, ...f }) => {
      next.set(f.path, sig)
      if (!this.baseline && this.sigs.get(f.path) !== sig) {
        fresh.push(f.path)
        f.changing = true
      }
      return f
    })
    this.sigs = next
    this.baseline = false
    files.sort((x, y) => treeOrder(x.path, y.path))
    this.publish({ repo: true, files })
    if (fresh.length) this.emit('fresh', fresh)
    await this.refreshDiffs(root, prefix)
  }

  private publish(s: ChangesState) {
    if (this.state && JSON.stringify(this.state) === JSON.stringify(s)) return
    this.state = s
    this.sink.broadcast({ t: 'changes', ...s })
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

/**
 * Project-tree order, as a file explorer shows it: segment by segment, folders before files at
 * each level, then by name (case-insensitive). The user asked for it (2026-12-11).
 */
export function treeOrder(a: string, b: string): number {
  const x = a.split('/'), y = b.split('/')
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const xDir = i < x.length - 1, yDir = i < y.length - 1
    if (x[i] === y[i]) continue
    if (xDir !== yDir) return xDir ? -1 : 1
    const c = x[i]!.localeCompare(y[i]!, undefined, { sensitivity: 'base', numeric: true })
    return c || (x[i]! < y[i]! ? -1 : 1)
  }
  return x.length - y.length
}
