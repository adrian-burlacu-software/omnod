// One live session per project folder, in memory. The alpha shows one agent: the current project's.
import { realpathSync, rmSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { findClaude, probeAgent, type AgentState } from './claude'
import { ClaudeSession, isMode, newId, validModel, restoreItems, vetStepTool, type Item, type Wire } from './session'
import { hub } from './hub'
import { changeWatcher, type ChangedFile, type StableFile } from './changes'
import { createProject, ensureGit, expandPath } from './projects'
import { loadAgentSettings, loadSessions, loadTranscript, markGone, recordSession, saveAgentSettings, saveTranscript, touch, type SessionEntry } from './store'

/** The one agent of the alpha; settings are kept per agent. */
const AGENT = 'claude'
/** Shown in place of the conversation when `--resume` finds nothing (E01-REQ-18). */
export const GONE_TEXT = "This session can't be resumed."
const SAVE_DELAY = 1500

const sessions = new Map<string, ClaudeSession>()
let current: string | null = null
let agent: AgentState = 'unknown'
let probing: Promise<AgentState> | null = null

export function agentState() { return agent }

function setAgent(s: AgentState) {
  if (s === agent) return
  const was = agent
  agent = s
  hub.broadcast({ t: 'agent', state: s })
  // Signed in or installed since: give the shown project the session it could not have before.
  if (s === 'ready' && (was === 'not-found' || was === 'signed-out') && current && !sessions.get(current)?.alive) {
    if (spawnFor(current, sessions.get(current))) hub.broadcast(helloMessage())
  }
}

/** Re-probes unless the agent is already known to be ready (a sign-in elsewhere shows on reconnect). */
export function refreshAgent(force = false): Promise<AgentState> {
  if (agent === 'ready' && !force) return Promise.resolve(agent)
  if (!probing) {
    probing = probeAgent()
      .then((s) => { setAgent(s); return s })
      .finally(() => { probing = null })
  }
  return probing
}

export function currentProjectPath(): string | null { return current }

export function currentSession(): ClaudeSession | null {
  return current ? sessions.get(current) ?? null : null
}

/** What the phone's session list shows for the current project, newest first. */
export function sessionList(): SessionEntry[] {
  return current ? loadSessions(current) : []
}

export function helloMessage() {
  const s = currentSession()
  return {
    t: 'hello',
    agent,
    project: current ? { name: basename(current) || current, path: current } : null,
    ...(s ? s.snapshot() : { items: [], cards: [], busy: false, ended: false, info: null }),
    sessions: sessionList(),
    sessionId: s?.sessionId ?? null,
    changes: changeWatcher.snapshot(),
  }
}

// Live change cards keep the last counts the list showed, for a file that leaves the list before the freeze.
changeWatcher.on('list', (files: ChangedFile[]) => {
  currentSession()?.seeCounts(files.map(f => ({ ...f, added: f.status === 'added' })))
})

// Story 2.4: live change cards are snapshotted once their file has settled for a poll.
changeWatcher.on('stable', (files: StableFile[]) => {
  void currentSession()?.seeStable(files.map(f => ({ path: f.path, sig: f.sig, add: f.add, del: f.del, ...(f.binary ? { binary: true } : {}), ...(f.status === 'added' ? { added: true } : {}) })))
})

// Q2a: a file that changed during the session gets one change card in its stream.
changeWatcher.on('fresh', (paths: string[]) => {
  const s = currentSession()
  if (!s || s.gone) return
  const files = changeWatcher.snapshot()?.files ?? []
  for (const p of paths) {
    const f = files.find(x => x.path === p)
    s.noteChange(p, f ? { add: f.add, del: f.del, binary: f.binary, added: f.status === 'added' } : undefined)
  }
})

function broadcastSessions() {
  hub.broadcast({ t: 'sessions', sessions: sessionList(), sessionId: currentSession()?.sessionId ?? null })
}

const MAX_SAVED_TEXT = 200_000
const capItem = (i: Item): Item => {
  const o: any = { ...i }
  for (const k of ['text', 'detail', 'title'] as const) if (typeof o[k] === 'string' && o[k].length > MAX_SAVED_TEXT) o[k] = o[k].slice(0, MAX_SAVED_TEXT)
  // A tool step's details, with the chat's caps; `running` is never saved.
  if (o.k === 'step' && o.tool) {
    const t = vetStepTool(o.tool)
    if (t) o.tool = t
    else delete o.tool
  }
  return o
}

interface Saver { flush: () => void, later: () => void, dirty: () => void }
const savers = new Map<ClaudeSession, Saver>()

/**
 * Saves the session's own items under its id: debounced while it streams, at once on turn end and
 * exit, only once the session is in the list (no orphan files), and only when something changed.
 */
function saver(s: ClaudeSession): Saver {
  let timer: ReturnType<typeof setTimeout> | null = null
  let changed = true
  const flush = () => {
    if (timer) { clearTimeout(timer); timer = null }
    if (!changed || !s.sessionId || s.gone || !recorded.has(s.sessionId)) return
    if (saveTranscript(s.sessionId, s.ownItems().map(capItem))) changed = false
  }
  const later = () => { changed = true; if (!timer) timer = setTimeout(flush, SAVE_DELAY) }
  return { flush, later, dirty: () => { changed = true } }
}

/** Session ids known to be in the list: resumed ones, and fresh ones once recorded. */
const recorded = new Set<string>()

function wire(s: ClaudeSession) {
  const save = saver(s)
  // A turn's change cards freeze after one poll, from the Changes list's counts (the watcher's
  // project is this session's only while it is the shown one).
  const mine = () => current === s.cwd && sessions.get(s.cwd) === s
  s.settle = () => (mine() ? changeWatcher.refresh([]) : Promise.resolve())
  s.countsFor = (p) => {
    const f = mine() ? changeWatcher.snapshot()?.files.find(x => x.path === p) : undefined
    return f ? { add: f.add, del: f.del, ...(f.binary ? { binary: true } : {}), ...(f.status === 'added' ? { added: true } : {}) } : null
  }
  // Story 2.4: the git objects of frozen cards' moments, kept only when they show the frozen counts.
  s.snapshotFor = cards => (mine() ? changeWatcher.snapshotsOf(cards) : Promise.resolve(cards.map(() => null)))
  savers.set(s, save)
  if (s.resumeId) recorded.add(s.resumeId)
  s.on('wire', (w: Wire) => {
    if (w.t === 'signed_out') { setAgent('signed-out'); return }
    // A session the agent no longer has shows nothing of its own; a fresh one replaces it on exit.
    if (s.gone) return
    if (w.t === 'item' || w.t === 'delta' || w.t === 'patch' || w.t === 'freeze' || w.t === 'step_out') save.later()
    if (sessions.get(s.cwd) === s && current === s.cwd) hub.broadcast(w)
  })
  // A turn ended (a result after a prompt): the chat is saved and the session counts as active now.
  s.on('turn_end', () => {
    save.flush()
    if (s.sessionId && recorded.has(s.sessionId)) touch(s.sessionId)
  })
  // E01-REQ-17: a session is recorded once its `system init` reports its id. A new id mid-run
  // (/clear) is a new entry; the old one keeps the items up to the change.
  s.on('session', (id: string, prev: { id: string, from: number, to: number } | null) => {
    if (prev && recorded.has(prev.id)) saveTranscript(prev.id, s.items.slice(prev.from, prev.to).filter(i => i.k !== 'ended').map(capItem))
    const now = Date.now()
    if (recordSession(s.cwd, { id, started: now, lastActive: now, label: s.label() })) recorded.add(id)
    save.dirty()
    save.flush()
    if (sessions.get(s.cwd) === s && current === s.cwd) broadcastSessions()
  })
  // Remember the user's confirmed model and mode for the next session (allow all never is: INV-2).
  // The agent's `default` model is the absence of a choice: nothing saved, no `--model`.
  s.on('remember', (kind: 'mode' | 'model', value: string) => {
    // Plan is never remembered (the user, 2026-12-11): it stays a choice for the session in front of you.
    if (kind === 'mode') { if (value !== 'plan') saveAgentSettings(AGENT, { mode: value }) }
    else saveAgentSettings(AGENT, { model: value === 'default' || !validModel(value) ? undefined : value })
  })
  s.on('models', (values: string[]) => { saveAgentSettings(AGENT, { models: values }) })
  s.on('drop_model', () => { saveAgentSettings(AGENT, { model: undefined }) })
  s.on('exit', () => {
    save.flush()
    savers.delete(s)
    if (!s.gone) return
    if (s.resumeId) markGone(s.resumeId)
    // The agent no longer has it: say so in place of the conversation and start a fresh session.
    if (sessions.get(s.cwd) !== s) return
    sessions.delete(s.cwd)
    if (current === s.cwd && spawnSession(s.cwd, { transcript: [{ k: 'note', id: newId(), text: GONE_TEXT }] })) hub.broadcast(helloMessage())
  })
}

/** The starting mode and model: the user's last confirmed picks, if still honoured. */
function startSettings(): { mode: string, model: string | null } {
  const saved = loadAgentSettings(AGENT)
  const mode = isMode(saved.mode) && saved.mode !== 'plan' ? saved.mode : 'auto'
  let model: string | null = saved.model ?? null
  if (model && (!validModel(model) || model === 'default' || (saved.models && !saved.models.includes(model)))) {
    saveAgentSettings(AGENT, { model: undefined })
    model = null
  }
  return { mode, model }
}

function spawnSession(cwd: string, o: { transcript?: Item[], resumeId?: string } = {}): ClaudeSession | null {
  const bin = findClaude()
  if (!bin) { setAgent('not-found'); return null }
  const s = new ClaudeSession({ cwd, bin, transcript: o.transcript, resumeId: o.resumeId, ...startSettings() })
  wire(s)
  sessions.set(cwd, s)
  s.start()
  return s
}

/** Resumes a recorded session with its saved chat shown. */
function spawnResumed(cwd: string, id: string) {
  return spawnSession(cwd, { resumeId: id, transcript: restoreItems(loadTranscript(id)) })
}

/**
 * Respawns after a session ended (Start again, reopening, a sign-in): a session that reported its
 * id resumes with `--resume`, keeping its chat; one that never did starts fresh under the old chat.
 */
function respawn(cwd: string, old: ClaudeSession) {
  if (old.sessionId && !old.gone) return spawnSession(cwd, { resumeId: old.sessionId, transcript: old.ownItems() })
  return spawnSession(cwd, { transcript: old.items })
}

/** 2b: a project with no live session resumes its most recent resumable one, else starts fresh. */
function spawnFor(cwd: string, old?: ClaudeSession) {
  if (old) return respawn(cwd, old)
  const last = loadSessions(cwd).find(e => !e.gone)
  return last ? spawnResumed(cwd, last.id) : spawnSession(cwd)
}

/** INV-1: switching away from `cwd`'s project would hide a permission card the agent is waiting on. */
function switchRefusal(cwd: string | null): string | null {
  const prev = currentSession()
  if (prev && prev.cwd !== cwd && prev.alive && (prev.busy || prev.cards.length > 0)) return `Claude is still working in ${prev.name}. Answer it or wait, then switch.`
  return null
}

/**
 * E02-REQ-11: New project. Refused before anything is created while Claude works or waits; a
 * folder made here whose open is refused anyway is removed again, so a retry is not "already exists".
 */
export async function createAndOpenProject(name: unknown): Promise<string | null> {
  const busy = switchRefusal(null)
  if (busy) return busy
  const made = await createProject(name)
  if ('error' in made) return made.error
  const err = await openProject(made.path)
  if (err) { try { rmSync(made.path, { recursive: true, force: true }) } catch { /* left behind */ } }
  return err
}

/** Opens a folder as the current project and spawns its session. Returns a plain error message on failure. */
export async function openProject(rawPath: unknown): Promise<string | null> {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return 'Pick a folder.'
  let cwd: string
  try {
    cwd = realpathSync(expandPath(rawPath.trim()))
    if (!statSync(cwd).isDirectory()) return 'That is not a folder.'
  } catch {
    return 'That folder does not exist.'
  }
  const busy = switchRefusal(cwd)
  if (busy) return busy
  // E02-REQ-12: git is set up before the watcher starts, so its first look already sees a repository.
  const setup = await ensureGit(cwd)
  // The agent may have started working while git ran; git set up still says so.
  const busyNow = switchRefusal(cwd)
  if (busyNow) {
    if (setup) hub.broadcast({ t: 'notice', text: setup.notice })
    return busyNow
  }
  const prev = currentSession()
  if (prev && prev.cwd !== cwd && prev.alive) {
    prev.stop()
    sessions.delete(prev.cwd)
  }
  current = cwd
  changeWatcher.setRoot(cwd)
  const existing = sessions.get(cwd)
  if (!existing || !existing.alive) {
    // Show the project, but do not start an agent that cannot work.
    if (agent !== 'not-found' && agent !== 'signed-out') spawnFor(cwd, existing)
  }
  hub.broadcast(helloMessage())
  if (setup) hub.broadcast({ t: 'notice', text: setup.notice })
  return null
}

/** Start again: respawn in the same folder, keeping the transcript on screen. */
export function restartSession(): string | null {
  if (!current) return 'Pick a project first.'
  const old = sessions.get(current)
  if (old?.alive) return null
  if (!findClaude()) { setAgent('not-found'); return 'Claude Code was not found.' }
  if (old) respawn(current, old)
  else spawnSession(current)
  hub.broadcast(helloMessage())
  return null
}

/** Story 1's rule: never leave a session the agent is working in or waiting on (INV-1). */
function idleOrRefuse(): string | null {
  const s = currentSession()
  if (s?.alive && (s.busy || s.cards.length > 0)) return `Claude is still working in ${s.name}. Answer it or wait, then switch.`
  return null
}

function replaceCurrent(start: (cwd: string) => ClaudeSession | null): string | null {
  if (!current) return 'Pick a project first.'
  if (agent === 'not-found' || agent === 'signed-out') return agent === 'not-found' ? 'Claude Code was not found.' : 'Sign in with Claude Code itself.'
  const busy = idleOrRefuse()
  if (busy) return busy
  if (!findClaude()) { setAgent('not-found'); return 'Claude Code was not found.' }
  const cwd = current
  const old = sessions.get(cwd)
  if (old) { old.stop(); sessions.delete(cwd) }
  if (!start(cwd)) return 'Claude Code was not found.'
  hub.broadcast(helloMessage())
  return null
}

/** E01-REQ-18: the current idle session stops and the picked one resumes with `--resume <id>`. */
export function resumeSession(id: unknown): string | null {
  if (!current) return 'Pick a project first.'
  const entry = typeof id === 'string' ? loadSessions(current).find(e => e.id === id) : undefined
  if (!entry) return 'That session is not in this project.'
  if (entry.gone) return GONE_TEXT
  const s = currentSession()
  if (s?.alive && s.sessionId === entry.id) {
    // Already the one showing: answer with a hello so the phone leaves the list.
    hub.broadcast(helloMessage())
    return null
  }
  return replaceCurrent(cwd => spawnResumed(cwd, entry.id))
}

/** A fresh session, recorded once it reports its id. */
export function newSession(): string | null {
  return replaceCurrent(cwd => spawnSession(cwd))
}

/** For tests and shutdown. */
export function stopAll() {
  // SIGTERM is not waited for: save every chat now.
  for (const sv of savers.values()) sv.flush()
  for (const s of sessions.values()) s.stop()
  sessions.clear()
  current = null
  changeWatcher.setRoot(null)
}
