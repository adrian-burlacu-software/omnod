// Fix by hand (story 3.3, E03-REQ-06..08, INV-4, INV-7): the file view's Save. Writes the working
// file whole or not at all (a temp file beside it, then a rename), keeping its mode, its line
// endings and its final newline; through a link inside the project, the file it points to. Text
// files only, inside the open project, vetted like `read` (tree.ts). Then the user's own edit is
// staged on its own (the user, 2026-12-12): Claude's unreviewed lines stay in Changes; an edit that
// cannot be told apart stays unstaged, tagged "yours". Never a commit.
//
// INV-4: every save carries the hash of the bytes the user started editing from (`base`). The file
// is hashed again right before the rename; if it differs (the agent, a tool, anything), nothing is
// written and the phone gets the disk's version to show beside the user's.
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, promises as fsp } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { changeWatcher, MAX_DIFF_BYTES, readStaged, sha1 } from './changes'
import { gitWrite, indexEntry, OUTSIDE, pathInside } from './git'

/** The base of a file that is not there (a save over a deleted file: Keep mine). */
export const NO_FILE = 'none'
export type Eol = 'lf' | 'crlf'

export interface SaveResult {
  ok: boolean
  /** the saved bytes' hash: the next save's base */
  hash?: string
  /** refused: the file changed since `base`. `text` is the disk's version (null: binary or too large) */
  conflict?: { text: string | null, hash: string }
  /** refused: the file is gone since `base` */
  deleted?: true
  message?: string
  /** saved, but the edit could not be staged on its own: it stays in Changes, tagged "yours" */
  yours?: true
  /** saved, but the bytes were already those: nothing written, nothing for the agent to hear */
  changed?: false
}

/** What a write left behind, for staging the user's own edit. */
interface Written { result: SaveResult, before?: Buffer, after?: Buffer, real?: string }

/** The hash a save is checked against: of the bytes alone (mode and time do not count). */
export const hashText = (buf: Buffer) => sha1(buf)

/** Line breaks mixed (LF beside CRLF) or a bare CR: a save would rewrite every ending, so read-only. */
export const mixedEol = (text: string) => /\r(?!\n)/.test(text) || (/\r\n/.test(text) && /(?<!\r)\n/.test(text))
export const MIXED_EOL = 'Mixed line endings: read-only here'

/**
 * Text Omnod can write back byte for byte: within the size limit, no NUL, valid UTF-8, one kind of
 * line ending.
 */
export function editableText(buf: Buffer): string | null {
  if (buf.length > MAX_DIFF_BYTES || buf.includes(0)) return null
  const text = buf.toString('utf8')
  if (Buffer.byteLength(text) !== buf.length || !Buffer.from(text, 'utf8').equals(buf)) return null
  return mixedEol(text) ? null : text
}

/** The file's line ending: CRLF when most line breaks are CRLF, else LF. */
export function eolOf(text: string): Eol {
  const crlf = text.match(/\r\n/g)?.length ?? 0
  const lf = (text.match(/\n/g)?.length ?? 0) - crlf
  return crlf > 0 && crlf >= lf ? 'crlf' : 'lf'
}

/**
 * The user's text (line breaks as the editor has them) as the file's bytes: every line break the
 * file's `eol`, and a final newline only when the file had one (`final`; null: as typed, for an
 * empty file).
 */
export function encodeText(text: string, eol: Eol, final: boolean | null): Buffer {
  let t = text.replace(/\r\n?/g, '\n')
  if (final === true && t.length && !t.endsWith('\n')) t += '\n'
  if (final === false) t = t.replace(/\n$/, '')
  if (eol === 'crlf') t = t.replace(/\n/g, '\r\n')
  return Buffer.from(t, 'utf8')
}

/** Writes a file whole or not at all: a temp file beside it, then a rename. Keeps `mode`. */
export async function atomicWrite(full: string, bytes: Buffer, mode: number) {
  const tmp = join(dirname(full), `.${basename(full)}.omnod-${randomUUID().slice(0, 8)}`)
  try {
    await fsp.writeFile(tmp, bytes, { mode })
    await fsp.chmod(tmp, mode)
    await fsp.rename(tmp, full)
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {})
    throw e
  }
}

/** One write to a working file at a time, nods and saves alike: two at once could both pass the stale check. */
let queue: Promise<unknown> = Promise.resolve()
export function serialWrite<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run
}

const gone = (e: unknown) => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException)?.code ?? '')
const within = (base: string, real: string) => real.startsWith(base.endsWith(sep) ? base : base + sep)

/**
 * Where `rel` is written: its real file (through a link inside the project), or, when it is gone,
 * the place it would be (its folder inside the project, no link left dangling there).
 */
type Place = { kind: 'file', real: string } | { kind: 'gone', full: string } | { kind: 'refused', message: string }
async function placeOf(root: string, rel: string): Promise<Place> {
  if (!pathInside(rel)) return { kind: 'refused', message: OUTSIDE }
  let base: string
  try { base = await fsp.realpath(root) } catch { return { kind: 'refused', message: 'The file could not be saved.' } }
  const full = join(base, rel)
  try {
    const real = await fsp.realpath(full)
    if (!within(base, real)) return { kind: 'refused', message: OUTSIDE }
    if (!(await fsp.stat(real)).isFile()) return { kind: 'refused', message: 'This file is read-only here.' }
    return { kind: 'file', real }
  } catch (e) {
    if (!gone(e)) return { kind: 'refused', message: 'The file could not be saved.' }
  }
  try {
    if (!within(base, await fsp.realpath(dirname(full))) && dirname(full) !== base) return { kind: 'refused', message: OUTSIDE }
  } catch { return { kind: 'gone', full: '' } }
  // A link to nothing is not a deleted file: never written through.
  try { await fsp.lstat(full); return { kind: 'refused', message: 'This file is read-only here.' } } catch { /* really gone */ }
  return { kind: 'gone', full }
}

/**
 * What is on disk now: the hash of its bytes (any size, streamed when too large), the bytes when
 * within MAX_DIFF_BYTES (else null), and its mode; or gone.
 */
type Disk = { hash: string, buf: Buffer | null, mode: number }
async function current(real: string): Promise<Disk | 'gone'> {
  try {
    const st = await fsp.stat(real)
    const mode = st.mode & 0o7777
    if (st.size <= MAX_DIFF_BYTES) {
      const buf = await fsp.readFile(real)
      if (buf.length <= MAX_DIFF_BYTES) return { hash: hashText(buf), buf, mode }
    }
    const h = createHash('sha1')
    await new Promise<void>((res, rej) => { createReadStream(real).on('data', d => h.update(d)).on('end', () => res()).on('error', rej) })
    return { hash: h.digest('hex'), buf: null, mode }
  } catch (e) {
    if (gone(e)) return 'gone'
    throw e
  }
}

/** The project-relative path of a real file (for the change watcher's hold), or null outside. */
async function relOf(root: string, real: string): Promise<string | null> {
  try {
    const base = await fsp.realpath(root)
    return within(base, real) ? relative(base, real).split(sep).join('/') : null
  } catch { return null }
}

/**
 * `keep`: Keep mine (or a save after Back to editing) over a disk version the phone was shown as a
 * conflict: checked against its hash only, even when that version is binary, too large or mixed.
 */
export interface SaveRequest { path: string, base: string, text: string, eol?: Eol, keep?: true }

/** Checks a `save` message from the phone; a string is the refusal. */
export function parseSave(m: any): SaveRequest | string {
  if (!m || typeof m.path !== 'string' || m.path.length > 4096 || !pathInside(m.path)) return OUTSIDE
  if (typeof m.base !== 'string' || m.base.length > 100) return 'The file could not be saved.'
  if (typeof m.text !== 'string') return 'The file could not be saved.'
  if (m.text.length > MAX_DIFF_BYTES || m.text.includes('\0')) return 'Too large or not text: not saved.'
  return { path: m.path, base: m.base, text: m.text, ...(m.eol === 'crlf' || m.eol === 'lf' ? { eol: m.eol } : {}), ...(m.keep === true ? { keep: true as const } : {}) }
}

/**
 * Saves the user's text to `rel` if the file is still the one hashed `base` (INV-4). A file gone
 * since is refused as `deleted`; `base` NO_FILE (Keep mine over a deletion) writes it back, with the
 * phone's `eol`, only while it is still gone. Never touches git.
 */
export function saveFile(root: string, req: SaveRequest, o: { prefix?: string | null } = {}): Promise<SaveResult> {
  return serialWrite(async () => {
    const w = await saveNow(root, req)
    if (!w.result.ok) return w.result
    // Saved: the user's own edit is accepted (staged) when it can be told apart (E03-REQ-07).
    if (!w.after) return w.result
    // Not a git project (or not asked): written, nothing staged, nothing to tag.
    if (o.prefix === undefined || o.prefix === null) return w.result
    if (!w.real) return { ...w.result, yours: true }
    const rel = await relOf(root, w.real)
    const staged = rel ? await stageOwnEdit(root, o.prefix, rel, w.before ?? null, w.after) : 'yours'
    return staged === 'staged' ? w.result : { ...w.result, yours: true }
  })
}

/**
 * Stages only the user's edit (the user, 2026-12-12): the index text with the change from `before`
 * (the working file before the save) to `after` (the saved bytes) applied, by `git merge-file`
 * (index as ours, before as base, after as theirs). Clean: that blob goes into the index, as the
 * nods do. Not clean, untracked, unmerged, binary, or the index moved meanwhile: nothing is staged.
 */
export async function stageOwnEdit(root: string, prefix: string, rel: string, before: Buffer | null, after: Buffer): Promise<'staged' | 'yours'> {
  const entry = await indexEntry(root, rel)
  // No index entry: the user never accepted this file, so its whole text is not the user's to stage.
  if (!entry || entry.conflict || before === null) return 'yours'
  const staged = await readStaged(root, entry)
  if (staged === null || staged === 'binary') return 'yours'
  let merged: Buffer
  if (staged.buf.equals(before)) merged = after
  else {
    const dir = await fsp.mkdtemp(join(tmpdir(), 'omnod-merge-'))
    try {
      const [ours, base, theirs] = ['ours', 'base', 'theirs'].map(n => join(dir, n))
      await fsp.writeFile(ours!, staged.buf)
      await fsp.writeFile(base!, before)
      await fsp.writeFile(theirs!, after)
      // Without -p, merge-file writes the result into `ours`, byte for byte; exit 0 only when clean.
      const r = await gitWrite(root, ['merge-file', '-q', ours!, base!, theirs!])
      if (r.code !== 0) return 'yours'
      merged = await fsp.readFile(ours!)
    } catch {
      return 'yours'
    } finally {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
    }
  }
  const h = await gitWrite(root, ['hash-object', '-w', `--path=${rel}`, '--stdin'], { input: merged })
  const oid = h.stdout.trim()
  if (h.code !== 0 || !/^[0-9a-f]{40,64}$/.test(oid)) return 'yours'
  // The index is the one merged against: a nod since would be overwritten otherwise.
  const now = await indexEntry(root, rel)
  if (!now || now.conflict || now.oid !== entry.oid || now.mode !== entry.mode) return 'yours'
  const r = await gitWrite(root, ['update-index', '--add', '--cacheinfo', `${entry.mode},${oid},${prefix}${rel}`])
  return r.code === 0 ? 'staged' : 'yours'
}

async function saveNow(root: string, req: SaveRequest): Promise<Written> {
  const place = await placeOf(root, req.path)
  if (place.kind === 'refused') return { result: { ok: false, message: place.message } }
  // The conflict always carries the real hash of the disk's bytes: Keep mine is checked against it.
  const refuseChanged = (now: Disk | 'gone'): Written => {
    if (now === 'gone') return { result: { ok: false, deleted: true, conflict: { text: null, hash: NO_FILE } } }
    const text = now.buf ? editableText(now.buf) : null
    return { result: { ok: false, conflict: { text, hash: now.hash }, ...(text === null ? { message: "The file is now binary, too large or mixed: it can't be shown." } : {}) } }
  }
  const refuse = (message: string): Written => ({ result: { ok: false, message } })

  if (place.kind === 'gone') {
    if (req.base !== NO_FILE) return refuseChanged('gone')
    if (!place.full) return refuse('Its folder is gone: the file could not be saved.')
    const bytes = encodeText(req.text, req.eol ?? 'lf', null)
    if (bytes.length > MAX_DIFF_BYTES) return refuse('Too large or not text: not saved.')
    // INV-4: still gone right before the write.
    try { await fsp.lstat(place.full); return refuseChanged(await current(place.full)) } catch { /* still gone */ }
    try { await atomicWrite(place.full, bytes, 0o644) } catch { return refuse('The file could not be saved.') }
    return { result: { ok: true, hash: hashText(bytes) }, after: bytes, real: await fsp.realpath(place.full).catch(() => undefined) }
  }

  let now
  try { now = await current(place.real) } catch { return refuse('The file could not be read.') }
  if (now === 'gone' || now.hash !== req.base) return refuseChanged(now)
  const old = now.buf ? editableText(now.buf) : null
  // Binary, too-large and mixed-ending files stay read-only, unless the user keeps their version
  // over one shown as a conflict (then its line ending is the draft's, its final newline as typed).
  if (old === null && !req.keep) return refuse('This file is read-only here.')
  const bytes = old === null ? encodeText(req.text, req.eol ?? 'lf', null) : encodeText(req.text, eolOf(old), old.length ? /\n$/.test(old) : null)
  if (bytes.length > MAX_DIFF_BYTES) return refuse('Too large or not text: not saved.')
  if (now.buf && bytes.equals(now.buf)) return { result: { ok: true, hash: req.base, changed: false } }
  // INV-4: hashed again right before the rename, so a write since the first check is not overwritten.
  let again
  try { again = await current(place.real) } catch { return refuse('The file could not be read.') }
  if (again === 'gone' || again.hash !== req.base) return refuseChanged(again)
  try { await atomicWrite(place.real, bytes, again.mode) } catch { return refuse('The file could not be saved.') }
  return { result: { ok: true, hash: hashText(bytes) }, ...(again.buf && old !== null ? { before: again.buf } : {}), after: bytes, real: place.real }
}

/**
 * The phone's `save` message in the open project (`root`): checks it, saves, then polls at once so
 * the Changes list has the hand edit before the reply (E03-REQ-07). Omnod's own write is held: the
 * list shows it, but never as fresh (no change card, no live dot).
 */
export async function saveMessage(root: string | null, m: any): Promise<SaveResult> {
  const req = parseSave(m)
  if (typeof req === 'string') return { ok: false, message: req }
  if (!root) return { ok: false, message: 'Pick a project first.' }
  const held = [req.path]
  try {
    const real = await fsp.realpath(join(root, req.path))
    const rel = await relOf(root, real)
    if (rel && rel !== req.path) held.push(rel)
  } catch { /* gone: its own path only */ }
  const mine = changeWatcher.openRoot === root
  // Staging needs the project's place in its repo; null: not a git project (nothing staged).
  const proj = mine ? await changeWatcher.project() : null
  if (mine) changeWatcher.hold(held)
  try {
    const r = await saveFile(root, req, { prefix: proj ? proj.prefix : null })
    // Tagged "yours" until it is nodded or changes again; a clean stage drops an old tag.
    if (mine && r.ok) for (const p of held) changeWatcher.setYours(p, !!r.yours)
    if (mine) await changeWatcher.refresh(held)
    return r
  } finally {
    if (mine) changeWatcher.release(held)
  }
}
