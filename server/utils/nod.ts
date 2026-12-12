// Nod (E02-REQ-05..10, INV-3, INV-4): accept or reject a whole file, or one change in it, from the
// phone. Accepting writes git's index (stage) only; rejecting writes the working file. Never a
// commit, `HEAD`, a branch or a remote, and never a shell.
//
// INV-4: every nod carries the hashes of the staged and working copies the phone was shown (as the
// diff message gave them). If either differs now, nothing is written and the phone gets the new diff.
// The server recomputes the changes from its own texts with the library the phone uses, so
// "change n" means the same on both sides; the phone's chunk ranges are only checked, never used.
import { randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { basename, dirname, join, sep } from 'node:path'
import { Text } from '@codemirror/state'
import { Chunk } from '@codemirror/merge'
import { gitWrite, indexEntry, pathInside } from './git'
import { changeWatcher, sha1, hashEntry, hashFileBytes, hashWorking, readStaged, readWorking } from './changes'
import { atomicWrite, serialWrite } from './save'

export const STALE_TEXT = 'The file changed. Here is the new diff.'
/** How long a reject's undo copy is kept: the phone shows Undo for about 8 s. */
export const UNDO_MS = 12_000
/** Bigger files are rejected without an undo copy in memory. */
export const MAX_UNDO_BYTES = 32 * 1024 * 1024

export type Verdict = 'accept' | 'reject'
export interface ChunkRange { fromA: number, toA: number, fromB: number, toB: number }
export interface NodRequest {
  path: string
  scope: 'file' | 'change'
  /** the change's place among the file's changes, from 0 (scope 'change') */
  index?: number
  /** the change's ranges as the phone has them, checked against the server's own */
  chunk?: ChunkRange
  verdict: Verdict
  stagedHash: string
  workingHash: string
}
export interface NodResult {
  ok: boolean
  message?: string
  /** refused because the file changed since the phone's diff */
  stale?: true
  /** a reject's undo: valid for UNDO_MS */
  undo?: { token: string, what: string }
}

const MAX_PATH = 4096
const isRange = (c: any): c is ChunkRange => !!c && typeof c === 'object' && ['fromA', 'toA', 'fromB', 'toB'].every(k => Number.isInteger(c[k]) && c[k] >= 0)

/** Checks a `nod` message from the phone; a string is the refusal. */
export function parseNod(m: any): NodRequest | string {
  if (!m || typeof m.path !== 'string' || m.path.length > MAX_PATH || !pathInside(m.path)) return 'That file is outside the project.'
  if (m.scope !== 'file' && m.scope !== 'change') return 'Nod a file or a change.'
  if (m.verdict !== 'accept' && m.verdict !== 'reject') return 'Accept or reject.'
  if (typeof m.stagedHash !== 'string' || typeof m.workingHash !== 'string' || m.stagedHash.length > 200 || m.workingHash.length > 200) return STALE_TEXT
  const r: NodRequest = { path: m.path, scope: m.scope, verdict: m.verdict, stagedHash: m.stagedHash, workingHash: m.workingHash }
  if (m.scope === 'change') {
    if (!Number.isInteger(m.index) || m.index < 0) return 'Pick a change first.'
    r.index = m.index
    if (m.chunk !== undefined) {
      if (!isRange(m.chunk)) return STALE_TEXT
      r.chunk = { fromA: m.chunk.fromA, toA: m.chunk.toA, fromB: m.chunk.fromB, toB: m.chunk.toB }
    }
  }
  return r
}

/** As the phone's diff view sees a text: every line break one `\n` (DiffView's `norm`). */
const norm = (s: string) => s.replace(/\r\n?/g, '\n')

/**
 * The changes between two texts, exactly as the phone's unified merge view builds them
 * (`unifiedMergeView` uses `Chunk.build` with `{ scanLimit: 500 }` over `\n`-split documents).
 */
export function chunksOf(staged: string, working: string): readonly Chunk[] {
  const a = Text.of(norm(staged).split('\n'))
  const b = Text.of(norm(working).split('\n'))
  return Chunk.build(a, b, { scanLimit: 500 })
}

/** A chunk as line ranges [from, to) in A and B (0-based line numbers). */
function lineRanges(c: Chunk, a: Text, b: Text) {
  const side = (from: number, to: number, end: number, doc: Text) => {
    const start = doc.lineAt(from).number - 1
    return from === to ? [start, start] : [start, doc.lineAt(end).number]
  }
  const [sa, ea] = side(c.fromA, c.toA, c.endA, a)
  const [sb, eb] = side(c.fromB, c.toB, c.endB, b)
  return { sa: sa!, ea: ea!, sb: sb!, eb: eb! }
}

/** Bytes split into lines that keep their own line breaks (\r\n, \r or \n), byte for byte. */
function splitLines(buf: Buffer): string[] {
  return buf.toString('latin1').match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? []
}
const joinLines = (lines: string[]) => Buffer.from(lines.join(''), 'latin1')

/**
 * Applies one change: accept gives the new staged bytes (staged with that change taken from the
 * working copy), reject the new working bytes (working with that change put back). Every other
 * line keeps its bytes. `stagedText`/`workingText` are the decoded texts of the two buffers.
 */
export function applyChunk(verdict: Verdict, chunk: Chunk, staged: { text: string, buf: Buffer }, working: { text: string, buf: Buffer }): Buffer {
  const a = Text.of(norm(staged.text).split('\n'))
  const b = Text.of(norm(working.text).split('\n'))
  const { sa, ea, sb, eb } = lineRanges(chunk, a, b)
  const la = splitLines(staged.buf), lb = splitLines(working.buf)
  return verdict === 'accept'
    ? joinLines([...la.slice(0, sa), ...lb.slice(sb, eb), ...la.slice(ea)])
    : joinLines([...lb.slice(0, sb), ...la.slice(sa, ea), ...lb.slice(eb)])
}

/** What a working file was before a reject, to put back on Undo. */
type Before = { kind: 'file', bytes: Buffer, mode: number } | { kind: 'link', target: string } | { kind: 'none' }
interface UndoEntry { root: string, path: string, before: Before, after: string, what: string, timer: ReturnType<typeof setTimeout> }
const undos = new Map<string, UndoEntry>()

/**
 * The real project folder, and the real folder of `rel`, when that stays inside it. A deleted
 * file's folder may be gone too (the agent removed a whole folder): the place is then worked out
 * from the deepest folder that still exists, so the deletion can still be accepted or put back.
 */
async function placeOf(root: string, rel: string): Promise<{ full: string } | null> {
  let base: string
  try { base = await fsp.realpath(root) } catch { return null }
  const rest = [basename(rel)]
  for (let dir = dirname(rel); ; dir = dirname(dir)) {
    try {
      const real = await fsp.realpath(join(base, dir))
      const inside = real === base || real.startsWith(base.endsWith(sep) ? base : base + sep)
      return inside ? { full: join(real, ...rest) } : null
    } catch (e) {
      if (!['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException)?.code ?? '') || dir === '.') return null
      // A link to nothing is not a missing folder: never written through.
      try { await fsp.lstat(join(base, dir)); return null } catch { /* really gone */ }
      rest.unshift(basename(dir))
    }
  }
}

/** The working hash of a snapshot, as hashWorking would give it (re-read when too big to keep). */
async function hashBefore(root: string, path: string, b: Before | 'too-big'): Promise<string | null> {
  if (b === 'too-big') return hashWorking(root, path)
  if (b.kind === 'none') return 'none'
  if (b.kind === 'link') return `l:${sha1(b.target)}`
  return hashFileBytes(b.bytes, b.mode)
}

async function snapshot(full: string): Promise<Before | 'too-big' | null> {
  let st
  try { st = await fsp.lstat(full) } catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { kind: 'none' } : null }
  try {
    if (st.isSymbolicLink()) return { kind: 'link', target: await fsp.readlink(full) }
    if (!st.isFile()) return null
    if (st.size > MAX_UNDO_BYTES) return 'too-big'
    return { kind: 'file', bytes: await fsp.readFile(full), mode: st.mode & 0o7777 }
  } catch { return null }
}

async function putBack(full: string, before: Before) {
  if (before.kind === 'none') { await fsp.rm(full, { force: true }); return }
  if (before.kind === 'link') {
    await fsp.rm(full, { force: true })
    await fsp.symlink(before.target, full)
    return
  }
  await fsp.mkdir(dirname(full), { recursive: true })
  await atomicWrite(full, before.bytes, before.mode)
}

function keepUndo(root: string, path: string, before: Before, after: string, what: string) {
  const token = randomUUID()
  const timer = setTimeout(() => undos.delete(token), UNDO_MS)
  timer.unref?.()
  undos.set(token, { root, path, before, after, what, timer })
  return { token, what }
}

const gitFailed = (r: { stderr: string }) =>
  /index\.lock/.test(r.stderr) ? 'Git is busy. Try again in a moment.' : `Git refused: ${(r.stderr.split('\n')[0] || 'unknown error').slice(0, 200)}`

// One write to a working file or the index at a time, nods and saves alike (save.ts `serialWrite`).

/**
 * Accepts or rejects a whole file or one change in it (E02-REQ-05/06/08/09). `prefix` is the
 * project's path in its repo. Refuses, writing nothing, when the file moved on (E02-REQ-10).
 */
export function nodFile(root: string, prefix: string, req: NodRequest): Promise<NodResult> {
  return serialWrite(() => nodNow(root, prefix, req))
}

async function nodNow(root: string, prefix: string, req: NodRequest): Promise<NodResult> {
  const { path } = req
  const place = await placeOf(root, path)
  if (!place) return { ok: false, message: 'That file is outside the project.' }
  const entry = await indexEntry(root, path)
  if (entry === undefined) return { ok: false, message: 'Git could not read the file.' }
  if (entry?.conflict) return { ok: false, message: 'The file has a merge conflict. Resolve it first.' }
  // INV-4: both copies must be the ones the phone showed.
  const workingHash = await hashWorking(root, path)
  if (hashEntry(entry) !== req.stagedHash || workingHash !== req.workingHash) return { ok: false, stale: true, message: STALE_TEXT }
  const name = basename(path)

  // A per-change reject of a new file's change (its only one) rejects the file: it is deleted (INV-3).
  if (req.scope === 'file' || (req.verdict === 'reject' && !entry)) {
    if (req.verdict === 'accept') {
      // INV-4: hashed again right before git runs, so a write since the first check is not staged unseen.
      if (await hashWorking(root, path) !== req.workingHash) return { ok: false, stale: true, message: STALE_TEXT }
      // E02-REQ-05: modified, deleted and new files alike.
      const r = await gitWrite(root, ['--literal-pathspecs', 'add', '-A', '--', path])
      return r.code === 0 ? { ok: true } : { ok: false, message: gitFailed(r) }
    }
    const before = await snapshot(place.full)
    if (before === null) return { ok: false, message: 'The file could not be read.' }
    // INV-4: the undo copy is the file about to be overwritten: it must be the one the phone showed.
    if (await hashBefore(root, path, before) !== req.workingHash) return { ok: false, stale: true, message: STALE_TEXT }
    if (entry) {
      // E02-REQ-06: the working file becomes the staged copy (a deleted file comes back).
      let r = await gitWrite(root, ['--literal-pathspecs', 'restore', '--worktree', '--', path])
      if (r.code !== 0 && !/index\.lock/.test(r.stderr)) r = await gitWrite(root, ['--literal-pathspecs', 'checkout', '--', path])
      if (r.code !== 0) return { ok: false, message: gitFailed(r) }
    } else {
      // INV-3: a rejected new file is gone.
      try { await fsp.rm(place.full, { force: true }) } catch { return { ok: false, message: 'The file could not be deleted.' } }
    }
    const after = await hashWorking(root, path)
    if (before === 'too-big' || after === null) return { ok: true, message: `Rejected ${name}. Too large to undo.` }
    return { ok: true, undo: keepUndo(root, path, before, after, name) }
  }

  // One change (E02-REQ-08/09): text files only, both copies present.
  const working = await readWorking(root, path)
  const staged = await readStaged(root, entry)
  if (working.kind !== 'text' || staged === null || staged === 'binary') return { ok: false, message: 'Accept or reject this file as a whole.' }
  // Read again with the hashes: a write between the check and the read is caught here.
  if (hashFileBytes(working.buf, working.mode) !== req.workingHash) return { ok: false, stale: true, message: STALE_TEXT }
  const chunks = chunksOf(staged.text, working.text)
  const same = (c: Chunk) => !req.chunk || (c.fromA === req.chunk.fromA && c.toA === req.chunk.toA && c.fromB === req.chunk.fromB && c.toB === req.chunk.toB)
  let chunk = chunks[req.index!]
  if (!chunk || !same(chunk)) chunk = req.chunk ? chunks.find(same) : undefined
  if (!chunk) return { ok: false, stale: true, message: STALE_TEXT }
  const n = chunks.indexOf(chunk) + 1

  if (req.verdict === 'accept') {
    // No patch: the new staged text goes into the index as a blob, keeping the entry's mode.
    const bytes = applyChunk('accept', chunk, staged, { text: working.text, buf: working.buf })
    const mode = entry?.mode ?? (working.mode & 0o111 ? '100755' : '100644')
    // `--path` (relative to the project, as git resolves it from here): the same eol and clean
    // filters as `git add` apply.
    const h = await gitWrite(root, ['hash-object', '-w', `--path=${path}`, '--stdin'], { input: bytes })
    const oid = h.stdout.trim()
    if (h.code !== 0 || !/^[0-9a-f]{40,64}$/.test(oid)) return { ok: false, message: gitFailed(h) }
    const r = await gitWrite(root, ['update-index', '--add', '--cacheinfo', `${mode},${oid},${prefix}${path}`])
    return r.code === 0 ? { ok: true } : { ok: false, message: gitFailed(r) }
  }

  const bytes = applyChunk('reject', chunk, staged, { text: working.text, buf: working.buf })
  try {
    await atomicWrite(place.full, bytes, working.mode & 0o7777)
  } catch {
    return { ok: false, message: 'The file could not be written.' }
  }
  const what = `change ${n} in ${name}`
  return { ok: true, undo: keepUndo(root, path, { kind: 'file', bytes: working.buf, mode: working.mode & 0o7777 }, hashFileBytes(bytes, working.mode), what) }
}

/**
 * INV-3 Undo: puts the working file back as it was before the reject, only while it is still
 * exactly as the reject left it. The undo copy is dropped either way.
 */
export function undoReject(root: string, token: unknown): Promise<NodResult & { path?: string }> {
  return serialWrite(async () => {
    const u = typeof token === 'string' ? undos.get(token) : undefined
    if (!u || u.root !== root) return { ok: false, message: 'Too late to undo.' }
    undos.delete(token as string)
    clearTimeout(u.timer)
    const place = await placeOf(root, u.path)
    if (!place) return { ok: false, message: 'The file could not be put back.', path: u.path }
    if (await hashWorking(root, u.path) !== u.after) return { ok: false, message: `${basename(u.path)} changed since. Nothing was undone.`, path: u.path }
    try {
      await putBack(place.full, u.before)
    } catch {
      return { ok: false, message: 'The file could not be put back.', path: u.path }
    }
    return { ok: true, path: u.path }
  })
}

/** Drops every undo copy (tests; a project switch keeps them: their root no longer matches). */
export function clearUndos() {
  for (const u of undos.values()) clearTimeout(u.timer)
  undos.clear()
}

/**
 * The phone's `nod` message: checks it, nods, then polls at once so the list and the open diff
 * arrive before the reply (the phone keeps its place by the reply). A stale refusal resends the diff.
 */
export async function nodMessage(m: any): Promise<NodResult> {
  const req = parseNod(m)
  if (typeof req === 'string') return { ok: false, message: req }
  const proj = await changeWatcher.project()
  if (!proj) return { ok: false, message: 'Pick a project in a git repository first.' }
  // Quiet from before the write until after the refresh: no poll in between takes Omnod's own
  // write for an outside change (no change card, no live dot).
  changeWatcher.hold([req.path])
  try {
    const r = await nodFile(proj.root, proj.prefix, req)
    // A nodded hand edit is no longer only "yours" (story 3.3).
    if (r.ok) changeWatcher.setYours(req.path, false)
    await changeWatcher.refresh([req.path])
    return r
  } finally {
    changeWatcher.release([req.path])
  }
}

/** The phone's `undo` message. */
export async function undoMessage(m: any): Promise<NodResult> {
  const proj = await changeWatcher.project()
  if (!proj) return { ok: false, message: 'Too late to undo.' }
  const held = typeof m?.token === 'string' ? undos.get(m.token)?.path : undefined
  if (held) changeWatcher.hold([held])
  try {
    const { path, ...r } = await undoReject(proj.root, m?.token)
    if (path) await changeWatcher.refresh([path])
    return r
  } finally {
    if (held) changeWatcher.release([held])
  }
}
