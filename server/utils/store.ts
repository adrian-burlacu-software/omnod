// Omnod's own small record, in ~/.local/state/omnod/ (E01-REQ-17): the sessions it started per
// project, a copy of what each chat showed, and the agent settings the user picked.
// INV-6: nothing here ever reads Claude Code's own files; only ids Omnod saw on stdout are kept.
// Every file is written atomically (temp file, then rename) with mode 0600, off the event loop: a
// long chat's saves never stall the server. Per file at most one write is in flight; a newer save
// waiting behind it replaces an older one (the newest content wins), and reads see the newest
// content at once. `flushStore()` waits for every write (shutdown, tests). A missing or corrupt file
// reads as empty, never as a crash; a failed write resolves false and the caller carries on.
import { readFileSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SessionEntry } from '../../shared/wire'

export type { SessionEntry }

/** Per agent: what the user last picked and the CLI confirmed (INV-2: never allow all). */
export interface AgentSettings {
  model?: string
  mode?: string
  /** the model values the agent last offered, to check a saved model before spawning */
  models?: string[]
}

export const MAX_SESSIONS_PER_PROJECT = 50
export const MAX_TRANSCRIPT_ITEMS = 2000

/** `OMNOD_STATE_DIR` (tests), else `$XDG_STATE_HOME/omnod`, else `~/.local/state/omnod`. Read at each call. */
export function stateDir(): string {
  if (process.env.OMNOD_STATE_DIR) return process.env.OMNOD_STATE_DIR
  const xdg = process.env.XDG_STATE_HOME
  return join(xdg && xdg.startsWith('/') ? xdg : join(homedir(), '.local', 'state'), 'omnod')
}

/** Session ids become file names: only the CLI's uuid-like ids pass. */
export const validId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(id)

let tmpSeq = 0
async function writeAtomic(file: string, data: string): Promise<boolean> {
  const tmp = `${file}.${process.pid}.${++tmpSeq}.tmp`
  try {
    await mkdir(join(file, '..'), { recursive: true, mode: 0o700 })
    await writeFile(tmp, data, { mode: 0o600 })
    await rename(tmp, file)
    return true
  } catch {
    try { await rm(tmp, { force: true }) } catch { /* nothing to clean */ }
    return false
  }
}

async function removeFile(file: string): Promise<boolean> {
  try { await rm(file, { force: true }); return true } catch { return false }
}

/**
 * What a write puts in the file: built only when needed (a read, or its write starting), at most
 * once, so a save replaced while it waits never builds its content. null: the file is removed.
 */
type Content = () => string | null
function content(data: string | null | (() => string)): Content {
  if (typeof data !== 'function') return () => data
  let built: string | undefined
  return () => (built ??= data())
}

/**
 * One file's writes. `latest`: the newest content asked for, which reads see until it is on disk.
 * `next`: the write waiting behind the one in flight, if any; a newer save replaces its content
 * and joins its waiters. `idle` settles once nothing is left to write.
 */
interface Slot {
  latest: Content
  next: { data: Content, waiters: ((ok: boolean) => void)[] } | null
  idle: Promise<void>
}
const slots = new Map<string, Slot>()

/**
 * Queues content for `file` (null: remove the file; a function: built when its write starts);
 * resolves once it, or newer content, is written.
 */
function enqueue(file: string, raw: string | null | (() => string)): Promise<boolean> {
  const data = content(raw)
  const fresh = !slots.has(file)
  const slot: Slot = slots.get(file) ?? { latest: data, next: null, idle: Promise.resolve() }
  slots.set(file, slot)
  slot.latest = data
  const done = new Promise<boolean>((resolve) => {
    if (slot.next) { slot.next.data = data; slot.next.waiters.push(resolve) }
    else slot.next = { data, waiters: [resolve] }
  })
  if (fresh) slot.idle = pump(file, slot)
  return done
}

async function pump(file: string, slot: Slot) {
  while (slot.next) {
    const job = slot.next
    slot.next = null
    let ok = false
    try {
      const data = job.data()
      ok = data === null ? await removeFile(file) : await writeAtomic(file, data)
    } catch { /* the content could not be built: nothing written */ }
    for (const w of job.waiters) w(ok)
  }
  // Written: the disk has the newest content. Failed: it keeps what it had, and so do reads.
  slots.delete(file)
}

/**
 * Waits until every queued write is on disk (or has failed), including writes queued by callers
 * reacting to one that just finished.
 */
export async function flushStore(): Promise<void> {
  do {
    await Promise.all([...slots.values()].map(s => s.idle))
    await new Promise(r => setImmediate(r))
  } while (slots.size)
}

/** Waits until `file` has no write queued or in flight. */
async function settled(file: string): Promise<void> {
  while (slots.has(file)) await slots.get(file)!.idle
}

function readJson(file: string): unknown {
  const slot = slots.get(file)
  try { return JSON.parse(slot ? slot.latest() ?? '' : readFileSync(file, 'utf8')) } catch { return null }
}

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)

// ---- sessions.json: { version: 1, projects: { [path]: SessionEntry[] } } ----

type SessionsFile = Record<string, SessionEntry[]>

function cleanEntry(e: unknown): SessionEntry | null {
  if (!isObj(e) || !validId(e.id)) return null
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const out: SessionEntry = { id: e.id, started: num(e.started), lastActive: num(e.lastActive) || num(e.started), label: typeof e.label === 'string' ? e.label.slice(0, 200) : '' }
  if (e.gone === true) out.gone = true
  return out
}

function readSessions(file = join(stateDir(), 'sessions.json')): SessionsFile {
  const raw = readJson(file)
  const out: SessionsFile = {}
  if (!isObj(raw) || !isObj(raw.projects)) return out
  for (const [path, list] of Object.entries(raw.projects)) {
    if (!Array.isArray(list)) continue
    const entries = list.map(cleanEntry).filter((e): e is SessionEntry => !!e)
    if (entries.length) out[path] = entries
  }
  return out
}

function writeSessions(data: SessionsFile): Promise<boolean> {
  return enqueue(join(stateDir(), 'sessions.json'), JSON.stringify({ version: 1, projects: data }))
}

const newestFirst = (a: SessionEntry, b: SessionEntry) => b.lastActive - a.lastActive

/** The sessions Omnod started in this project, newest first. */
export function loadSessions(project: string): SessionEntry[] {
  return (readSessions()[project] ?? []).sort(newestFirst)
}

/** Adds or replaces an entry; keeps the newest 50 per project and drops the others' transcripts. */
export function recordSession(project: string, entry: SessionEntry): Promise<boolean> {
  const clean = cleanEntry(entry)
  if (!clean) return Promise.resolve(false)
  const data = readSessions()
  const list = (data[project] ?? []).filter(e => e.id !== clean.id)
  list.push(clean)
  list.sort(newestFirst)
  const dropped = list.splice(MAX_SESSIONS_PER_PROJECT)
  data[project] = list
  return writeSessions(data).then((ok) => {
    if (ok) for (const d of dropped) void removeTranscript(d.id)
    return ok
  })
}

/**
 * Whether the entry is in sessions.json on disk once every queued write to it has landed: a failed
 * write may have been followed by one that put it there.
 */
export async function sessionOnDisk(id: string): Promise<boolean> {
  const file = join(stateDir(), 'sessions.json')
  await settled(file)
  return Object.values(readSessions(file)).some(list => list.some(e => e.id === id))
}

function update(id: string, change: (e: SessionEntry) => void): Promise<boolean> {
  if (!validId(id)) return Promise.resolve(false)
  const data = readSessions()
  let found = false
  for (const list of Object.values(data)) for (const e of list) if (e.id === id) { change(e); found = true }
  return found ? writeSessions(data) : Promise.resolve(false)
}

/** The session was active now. */
export function touch(id: string, at = Date.now()): Promise<boolean> {
  return update(id, (e) => { e.lastActive = Math.max(e.lastActive, at) })
}

/** The agent no longer has this session. */
export function markGone(id: string): Promise<boolean> {
  return update(id, (e) => { e.gone = true })
}

// ---- transcripts/<id>.json: { version: 1, items: [...] } ----

const transcriptFile = (id: string) => join(stateDir(), 'transcripts', `${id}.json`)

/**
 * Saves the chat's items (oldest dropped past 2,000). A function is called only when the write
 * starts (or the transcript is read first), so a save replaced by a newer one costs nothing.
 */
export function saveTranscript(id: string, items: readonly unknown[] | (() => readonly unknown[])): Promise<boolean> {
  if (!validId(id)) return Promise.resolve(false)
  return enqueue(transcriptFile(id), () => JSON.stringify({ version: 1, items: (typeof items === 'function' ? items() : items).slice(-MAX_TRANSCRIPT_ITEMS) }))
}

/** The saved items, unchecked beyond being objects (the caller vets each kind); [] if none. */
export function loadTranscript(id: string): Record<string, unknown>[] {
  if (!validId(id)) return []
  const raw = readJson(transcriptFile(id))
  if (!isObj(raw) || !Array.isArray(raw.items)) return []
  return raw.items.filter(isObj).slice(-MAX_TRANSCRIPT_ITEMS)
}

function removeTranscript(id: string): Promise<boolean> {
  if (!validId(id)) return Promise.resolve(false)
  return enqueue(transcriptFile(id), null)
}

// ---- settings.json: { version: 1, agents: { [agent]: AgentSettings } } ----

function readSettings(): Record<string, AgentSettings> {
  const raw = readJson(join(stateDir(), 'settings.json'))
  const out: Record<string, AgentSettings> = {}
  if (!isObj(raw) || !isObj(raw.agents)) return out
  for (const [agent, s] of Object.entries(raw.agents)) {
    if (!isObj(s)) continue
    const a: AgentSettings = {}
    if (typeof s.model === 'string' && s.model) a.model = s.model.slice(0, 100)
    if (typeof s.mode === 'string' && s.mode) a.mode = s.mode.slice(0, 40)
    if (Array.isArray(s.models)) a.models = s.models.filter((m: unknown): m is string => typeof m === 'string').slice(0, 100)
    out[agent] = a
  }
  return out
}

export function loadAgentSettings(agent: string): AgentSettings {
  return readSettings()[agent] ?? {}
}

/** Merges a change into the agent's settings; `undefined` values remove the key. */
export function saveAgentSettings(agent: string, change: Partial<Record<keyof AgentSettings, unknown>>): Promise<boolean> {
  const all = readSettings()
  const cur: Record<string, unknown> = { ...all[agent] }
  for (const [k, v] of Object.entries(change)) {
    if (v === undefined) delete cur[k]
    else cur[k] = v
  }
  all[agent] = cur as AgentSettings
  return enqueue(join(stateDir(), 'settings.json'), JSON.stringify({ version: 1, agents: all }))
}
