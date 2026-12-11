// Omnod's own small record, in ~/.local/state/omnod/ (E01-REQ-17): the sessions it started per
// project, a copy of what each chat showed, and the agent settings the user picked.
// INV-6: nothing here ever reads Claude Code's own files; only ids Omnod saw on stdout are kept.
// Every file is written atomically (temp file, then rename) with mode 0600. A missing or corrupt
// file reads as empty, never as a crash; a failed write returns false and the caller carries on.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface SessionEntry {
  id: string
  /** ms since the epoch */
  started: number
  lastActive: number
  /** the first user prompt, first line, about 60 characters */
  label: string
  /** the agent no longer has it ("This session can't be resumed") */
  gone?: boolean
}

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
function writeAtomic(file: string, data: string): boolean {
  const tmp = `${file}.${process.pid}.${++tmpSeq}.tmp`
  try {
    mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 })
    writeFileSync(tmp, data, { mode: 0o600 })
    renameSync(tmp, file)
    return true
  } catch {
    try { rmSync(tmp, { force: true }) } catch { /* nothing to clean */ }
    return false
  }
}

function readJson(file: string): unknown {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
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

function readSessions(): SessionsFile {
  const raw = readJson(join(stateDir(), 'sessions.json'))
  const out: SessionsFile = {}
  if (!isObj(raw) || !isObj(raw.projects)) return out
  for (const [path, list] of Object.entries(raw.projects)) {
    if (!Array.isArray(list)) continue
    const entries = list.map(cleanEntry).filter((e): e is SessionEntry => !!e)
    if (entries.length) out[path] = entries
  }
  return out
}

function writeSessions(data: SessionsFile): boolean {
  return writeAtomic(join(stateDir(), 'sessions.json'), JSON.stringify({ version: 1, projects: data }))
}

const newestFirst = (a: SessionEntry, b: SessionEntry) => b.lastActive - a.lastActive

/** The sessions Omnod started in this project, newest first. */
export function loadSessions(project: string): SessionEntry[] {
  return (readSessions()[project] ?? []).sort(newestFirst)
}

/** Adds or replaces an entry; keeps the newest 50 per project and drops the others' transcripts. */
export function recordSession(project: string, entry: SessionEntry): boolean {
  const clean = cleanEntry(entry)
  if (!clean) return false
  const data = readSessions()
  const list = (data[project] ?? []).filter(e => e.id !== clean.id)
  list.push(clean)
  list.sort(newestFirst)
  const dropped = list.splice(MAX_SESSIONS_PER_PROJECT)
  data[project] = list
  const ok = writeSessions(data)
  if (ok) for (const d of dropped) removeTranscript(d.id)
  return ok
}

function update(id: string, change: (e: SessionEntry) => void): boolean {
  if (!validId(id)) return false
  const data = readSessions()
  let found = false
  for (const list of Object.values(data)) for (const e of list) if (e.id === id) { change(e); found = true }
  return found && writeSessions(data)
}

/** The session was active now. */
export function touch(id: string, at = Date.now()): boolean {
  return update(id, (e) => { e.lastActive = Math.max(e.lastActive, at) })
}

/** The agent no longer has this session. */
export function markGone(id: string): boolean {
  return update(id, (e) => { e.gone = true })
}

/** Sets the label if the entry has none yet. */
export function labelSession(id: string, label: string): boolean {
  return update(id, (e) => { if (!e.label) e.label = label })
}

// ---- transcripts/<id>.json: { version: 1, items: [...] } ----

const transcriptFile = (id: string) => join(stateDir(), 'transcripts', `${id}.json`)

/** Saves the chat's items (oldest dropped past 2,000). */
export function saveTranscript(id: string, items: readonly unknown[]): boolean {
  if (!validId(id)) return false
  return writeAtomic(transcriptFile(id), JSON.stringify({ version: 1, items: items.slice(-MAX_TRANSCRIPT_ITEMS) }))
}

/** The saved items, unchecked beyond being objects (the caller vets each kind); [] if none. */
export function loadTranscript(id: string): Record<string, unknown>[] {
  if (!validId(id)) return []
  const raw = readJson(transcriptFile(id))
  if (!isObj(raw) || !Array.isArray(raw.items)) return []
  return raw.items.filter(isObj).slice(-MAX_TRANSCRIPT_ITEMS)
}

function removeTranscript(id: string) {
  if (!validId(id)) return
  try { rmSync(transcriptFile(id), { force: true }) } catch { /* already gone */ }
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
export function saveAgentSettings(agent: string, change: Partial<Record<keyof AgentSettings, unknown>>): boolean {
  const all = readSettings()
  const cur: Record<string, unknown> = { ...all[agent] }
  for (const [k, v] of Object.entries(change)) {
    if (v === undefined) delete cur[k]
    else cur[k] = v
  }
  all[agent] = cur as AgentSettings
  return writeAtomic(join(stateDir(), 'settings.json'), JSON.stringify({ version: 1, agents: all }))
}
