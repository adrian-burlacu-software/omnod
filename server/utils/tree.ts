// Browse and read (story 3.1, E03-REQ-01..03): the project tree one folder at a time, and one open
// file per phone, resent when it changes. Never a write: saves are save.ts's (story 3.3).
// Paths stay inside the project by realpath, as the diffs do (readWorking); a link that points out
// of the project is listed as `link-out` and is never read.
import { promises as fsp } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { changeWatcher, nameOrder, readWorking } from './changes'
import { OUTSIDE, pathInside } from './git'
import { editableText, eolOf, hashText, MIXED_EOL, mixedEol, type Eol } from './save'
import { hub, type HubPeer } from './hub'

export type EntryKind = 'dir' | 'file' | 'link-out'
export interface TreeEntry { name: string, kind: EntryKind }

/** One folder's listing for the Files sheet; `error` in words when it cannot be listed. */
export interface LsMessage { t: 'ls', dir: string, project: string, entries?: TreeEntry[], error?: string }

/** One file for the file view: its text, or why there is none. */
export interface ReadMessage {
  t: 'read'
  path: string
  /** null with `binary`, `deleted` or `note` */
  text: string | null
  /** over MAX_DIFF_BYTES or with a NUL byte, as the diffs */
  binary?: true
  deleted?: true
  /** not shown, and why ("Outside the project") */
  note?: string
  /**
   * Story 3.3: the hash of the bytes read, the base a save is checked against (INV-4), and the
   * file's line ending. Only on text Omnod can write back byte for byte: without it, read-only.
   */
  hash?: string
  eol?: Eol
  /** shown, but not editable, and why ("Mixed line endings: read-only here") */
  readonly?: string
}

export const CANT_LIST = "Can't read this folder"

const gone = (e: unknown) => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException)?.code ?? '')
const within = (base: string, real: string) => real === base || real.startsWith(base.endsWith(sep) ? base : base + sep)

/** A folder path as the phone sends it: '' is the project itself; no trailing slash. */
function cleanDir(dir: unknown): string | null {
  if (dir === '' || dir === undefined || dir === null) return ''
  if (typeof dir !== 'string' || dir.length > 4096) return null
  const d = dir.replace(/\/+$/, '')
  return d === '' ? '' : pathInside(d) ? d : null
}

/**
 * One level of a project folder (E03-REQ-01): everything but `.git`, folders first, then files, by
 * name as the Changes list orders them (treeOrder). A link whose realpath leaves the project is
 * `link-out`; a link inside counts as what it points to.
 */
export async function listDir(root: string, dir: unknown): Promise<{ entries: TreeEntry[] } | { error: string }> {
  const rel = cleanDir(dir)
  if (rel === null) return { error: OUTSIDE }
  let base: string
  try { base = await fsp.realpath(root) } catch { return { error: CANT_LIST } }
  const full = join(base, rel)
  try {
    if (!within(base, await fsp.realpath(full))) return { error: OUTSIDE }
  } catch { return { error: CANT_LIST } }
  let list
  try { list = await fsp.readdir(full, { withFileTypes: true }) } catch { return { error: CANT_LIST } }
  const entries = await Promise.all(list.filter(d => d.name !== '.git').map(async (d): Promise<TreeEntry> => {
    if (d.isDirectory()) return { name: d.name, kind: 'dir' }
    if (!d.isSymbolicLink()) return { name: d.name, kind: 'file' }
    try {
      const real = await fsp.realpath(join(full, d.name))
      if (!within(base, real)) return { name: d.name, kind: 'link-out' }
      return { name: d.name, kind: (await fsp.stat(real)).isDirectory() ? 'dir' : 'file' }
    } catch {
      // A link to nothing: listed as a file; reading it says so.
      return { name: d.name, kind: 'file' }
    }
  }))
  entries.sort((a, b) => (a.kind === 'dir') !== (b.kind === 'dir') ? (a.kind === 'dir' ? -1 : 1) : nameOrder(a.name, b.name))
  return { entries }
}

export async function lsMessage(root: string | null, dir: unknown): Promise<LsMessage> {
  const d = typeof dir === 'string' ? dir.replace(/\/+$/, '') : ''
  if (!root) return { t: 'ls', dir: d, project: '', error: 'Pick a project first.' }
  return { t: 'ls', dir: d, project: root, ...(await listDir(root, dir)) }
}

/**
 * One project file for the file view (E03-REQ-02): text up to MAX_DIFF_BYTES without NUL bytes
 * (readWorking, following a link that stays inside), else binary; `deleted` when it is gone.
 */
export async function readProjectFile(root: string, rel: string): Promise<ReadMessage> {
  const msg = (o: Partial<ReadMessage>): ReadMessage => ({ t: 'read', path: rel, text: null, ...o })
  if (!pathInside(rel)) return msg({ note: OUTSIDE })
  let base: string
  try { base = await fsp.realpath(root) } catch { return msg({ note: "Can't read this file" }) }
  const full = join(base, rel)
  let real: string
  try { real = await fsp.realpath(full) } catch (e) {
    if (!gone(e)) return msg({ note: "Can't read this file" })
    // Gone through a link out of the project is outside too: nothing said about what is there.
    try { if (!within(base, await fsp.realpath(dirname(full)))) return msg({ note: OUTSIDE }) } catch { /* its folder is gone too */ }
    // A link to nothing is not a deleted file.
    try { await fsp.lstat(full); return msg({ note: 'This link points to nothing' }) } catch { return msg({ deleted: true }) }
  }
  if (!within(base, real)) return msg({ note: OUTSIDE })
  try {
    if ((await fsp.stat(real)).isDirectory()) return msg({ note: 'This is a folder' })
  } catch (e) { return gone(e) ? msg({ deleted: true }) : msg({ note: "Can't read this file" }) }
  const r = await readWorking(root, rel, { follow: true })
  if (r.kind === 'text') {
    const editable = editableText(r.buf) !== null
    return msg({ text: r.text, ...(editable ? { hash: hashText(r.buf), eol: eolOf(r.text) } : mixedEol(r.text) ? { readonly: MIXED_EOL } : {}) })
  }
  if (r.kind === 'binary') return msg({ binary: true })
  if (r.kind === 'missing') return msg({ deleted: true })
  return msg({ note: "Can't read this file" })
}

/** The file's size and mtime (through links), or 'gone'. */
async function readSig(root: string, rel: string): Promise<string> {
  try {
    const st = await fsp.stat(join(root, rel))
    return `${st.size}:${st.mtimeMs}`
  } catch {
    return 'gone'
  }
}

interface Sink { send: (peer: HubPeer, msg: unknown) => void }

/**
 * The open file of each phone (E03-REQ-02), as ChangeWatcher keeps its diffs: sent now, then again
 * after a poll that sees its size or mtime change. `pending`: the first read is on its way.
 */
export class FileWatcher {
  private subs = new Map<string, { peer: HubPeer, path: string, sig: string | null, pending: boolean }>()

  constructor(private sink: Sink, private rootOf: () => string | null) {}

  async subscribe(peer: HubPeer, path: unknown) {
    if (typeof path !== 'string' || path.length > 4096 || !pathInside(path)) {
      this.subs.delete(peer.id)
      this.sink.send(peer, { t: 'read', path: typeof path === 'string' ? path : '', text: null, note: OUTSIDE } satisfies ReadMessage)
      return
    }
    const sub = { peer, path, sig: null as string | null, pending: true }
    this.subs.set(peer.id, sub)
    const root = this.rootOf()
    // Never silence: the phone would show "Loading…" for good.
    if (!root) { sub.pending = false; this.sink.send(peer, { t: 'read', path, text: null, note: 'Pick a project first.' } satisfies ReadMessage); return }
    const sig = await readSig(root, path)
    const msg = await readProjectFile(root, path)
    if (this.subs.get(peer.id) !== sub || this.rootOf() !== root) return
    sub.sig = sig
    sub.pending = false
    this.sink.send(peer, msg)
  }

  unsubscribe(peerId: string) { this.subs.delete(peerId) }

  /** The project changed: the old one's files are not resent. */
  clear() { this.subs.clear() }

  /** After a poll: resends every open file whose size or mtime changed. */
  async refresh(root: string) {
    for (const sub of [...this.subs.values()]) {
      if (sub.pending) continue
      const sig = await readSig(root, sub.path)
      if (sig === sub.sig) continue
      const msg = await readProjectFile(root, sub.path)
      if (this.subs.get(sub.peer.id) !== sub || this.rootOf() !== root) continue
      // A passing read error is tried again at the next poll rather than shown over the text.
      if (msg.note === "Can't read this file") continue
      sub.sig = sig
      this.sink.send(sub.peer, msg)
    }
  }
}

/** The one file watcher, polled with the change watcher of the open project. */
export const fileWatcher = new FileWatcher(hub, () => changeWatcher.openRoot)
changeWatcher.afterPoll = root => fileWatcher.refresh(root)
changeWatcher.on('root', () => fileWatcher.clear())
