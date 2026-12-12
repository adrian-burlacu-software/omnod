// One live session per project folder, in memory. The alpha shows one agent: the current project's.
// All of it lives in a SessionManager, so a second agent or project can have its own; the server
// uses the one default instance, `sessionManager`.
import { realpathSync, rmSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { findClaude, probeAgent, type AgentState } from './claude'
import { ClaudeSession, isMode, newId, validModel, restoreItems, vetStepTool, type Item, type Wire } from './session'
import { hub as defaultHub } from './hub'
import { changeWatcher, type ChangedFile, type StableFile } from './changes'
import { createProject, ensureGit, expandPath } from './projects'
import { flushStore, loadAgentSettings, loadSessions, loadTranscript, markGone, recordSession, saveAgentSettings, saveTranscript, sessionOnDisk, touch, type SessionEntry } from './store'

/** The one agent of the alpha; settings are kept per agent. */
const AGENT = 'claude'
/** Shown in place of the conversation when `--resume` finds nothing (E01-REQ-18). */
export const GONE_TEXT = "This session can't be resumed."
const SAVE_DELAY = 1500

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

/** Where the manager's messages go: the phones. */
type Hub = Pick<typeof defaultHub, 'broadcast'>

export class SessionManager {
  private readonly sessions = new Map<string, ClaudeSession>()
  private current: string | null = null
  private agent: AgentState = 'unknown'
  private probing: Promise<AgentState> | null = null
  private readonly savers = new Map<ClaudeSession, Saver>()
  /** Session ids known to be in the list: resumed ones, and fresh ones once recorded. */
  private readonly recorded = new Set<string>()

  /**
   * The change watcher (`changeWatcher`) is one per process: the WebSocket, nods, saves and the
   * file view use it too. The manager follows it and points it at the shown project.
   */
  constructor(private readonly hub: Hub = defaultHub) {
    const watcher = changeWatcher
    // Live change cards keep the last counts the list showed, for a file that leaves the list before the freeze.
    watcher.on('list', (files: ChangedFile[]) => {
      this.currentSession()?.seeCounts(files.map(f => ({ ...f, added: f.status === 'added' })))
    })
    // Story 2.4: live change cards are snapshotted once their file has settled for a poll.
    watcher.on('stable', (files: StableFile[]) => {
      void this.currentSession()?.seeStable(files.map(f => ({ path: f.path, sig: f.sig, add: f.add, del: f.del, ...(f.binary ? { binary: true } : {}), ...(f.status === 'added' ? { added: true } : {}) })))
    })
    // Q2a: a file that changed during the session gets one change card in its stream.
    watcher.on('fresh', (paths: string[]) => {
      const s = this.currentSession()
      if (!s || s.gone) return
      const files = watcher.snapshot()?.files ?? []
      for (const p of paths) {
        const f = files.find(x => x.path === p)
        s.noteChange(p, f ? { add: f.add, del: f.del, binary: f.binary, added: f.status === 'added' } : undefined)
      }
    })
  }

  agentState() { return this.agent }

  private setAgent(s: AgentState) {
    if (s === this.agent) return
    const was = this.agent
    this.agent = s
    this.hub.broadcast({ t: 'agent', state: s })
    // Signed in or installed since: give the shown project the session it could not have before.
    const cur = this.current
    if (s === 'ready' && (was === 'not-found' || was === 'signed-out') && cur && !this.sessions.get(cur)?.alive) {
      if (this.spawnFor(cur, this.sessions.get(cur))) this.hub.broadcast(this.helloMessage())
    }
  }

  /** Re-probes unless the agent is already known to be ready (a sign-in elsewhere shows on reconnect). */
  refreshAgent(force = false): Promise<AgentState> {
    if (this.agent === 'ready' && !force) return Promise.resolve(this.agent)
    if (!this.probing) {
      this.probing = probeAgent()
        .then((s) => { this.setAgent(s); return s })
        .finally(() => { this.probing = null })
    }
    return this.probing
  }

  currentProjectPath(): string | null { return this.current }

  currentSession(): ClaudeSession | null {
    return this.current ? this.sessions.get(this.current) ?? null : null
  }

  /** What the phone's session list shows for the current project, newest first. */
  sessionList(): SessionEntry[] {
    return this.current ? loadSessions(this.current) : []
  }

  helloMessage() {
    const s = this.currentSession()
    const cur = this.current
    return {
      t: 'hello',
      agent: this.agent,
      project: cur ? { name: basename(cur) || cur, path: cur } : null,
      ...(s ? s.snapshot() : { items: [], cards: [], busy: false, ended: false, info: null }),
      sessions: this.sessionList(),
      sessionId: s?.sessionId ?? null,
      changes: changeWatcher.snapshot(),
    }
  }

  private broadcastSessions() {
    this.hub.broadcast({ t: 'sessions', sessions: this.sessionList(), sessionId: this.currentSession()?.sessionId ?? null })
  }

  /**
   * Saves the session's own items under its id: debounced while it streams, at once on turn end and
   * exit, only once the session is in the list (no orphan files), and only when something changed.
   * The write itself runs off the event loop (store.ts); a failed one is tried again at the next save.
   */
  private saver(s: ClaudeSession): Saver {
    let timer: ReturnType<typeof setTimeout> | null = null
    let changed = true
    const flush = () => {
      if (timer) { clearTimeout(timer); timer = null }
      if (!changed || !s.sessionId || s.gone || !this.recorded.has(s.sessionId)) return
      changed = false
      // Built when the write starts: a save replaced by a newer one never copies the chat.
      void saveTranscript(s.sessionId, () => s.ownItems().map(capItem)).then((ok) => { if (!ok) changed = true })
    }
    const later = () => { changed = true; if (!timer) timer = setTimeout(flush, SAVE_DELAY) }
    return { flush, later, dirty: () => { changed = true } }
  }

  private wire(s: ClaudeSession) {
    const save = this.saver(s)
    // A turn's change cards freeze after one poll, from the Changes list's counts (the watcher's
    // project is this session's only while it is the shown one).
    const mine = () => this.current === s.cwd && this.sessions.get(s.cwd) === s
    s.settle = () => (mine() ? changeWatcher.refresh([]) : Promise.resolve())
    s.countsFor = (p) => {
      const f = mine() ? changeWatcher.snapshot()?.files.find(x => x.path === p) : undefined
      return f ? { add: f.add, del: f.del, ...(f.binary ? { binary: true } : {}), ...(f.status === 'added' ? { added: true } : {}) } : null
    }
    // Story 2.4: the git objects of frozen cards' moments, kept only when they show the frozen counts.
    s.snapshotFor = cards => (mine() ? changeWatcher.snapshotsOf(cards) : Promise.resolve(cards.map(() => null)))
    this.savers.set(s, save)
    if (s.resumeId) this.recorded.add(s.resumeId)
    s.on('wire', (w: Wire) => {
      if (w.t === 'signed_out') { this.setAgent('signed-out'); return }
      // A session the agent no longer has shows nothing of its own; a fresh one replaces it on exit.
      if (s.gone) return
      if (w.t === 'item' || w.t === 'delta' || w.t === 'patch' || w.t === 'freeze' || w.t === 'step_out') save.later()
      if (mine()) this.hub.broadcast(w)
    })
    // A turn ended (a result after a prompt): the chat is saved and the session counts as active now.
    s.on('turn_end', () => {
      save.flush()
      if (s.sessionId && this.recorded.has(s.sessionId)) void touch(s.sessionId)
    })
    // E01-REQ-17: a session is recorded once its `system init` reports its id. A new id mid-run
    // (/clear) is a new entry; the old one keeps the items up to the change.
    s.on('session', (id: string, prev: { id: string, from: number, to: number } | null) => {
      if (prev && this.recorded.has(prev.id)) void saveTranscript(prev.id, s.items.slice(prev.from, prev.to).filter(i => i.k !== 'ended').map(capItem))
      const now = Date.now()
      // Counted as recorded only once the entry is on disk (no orphan transcript). A failed write
      // may have been followed by a queued one that put it there: check the file once it settles.
      void recordSession(s.cwd, { id, started: now, lastActive: now, label: s.label() })
        .then(ok => ok || sessionOnDisk(id))
        .then((ok) => {
          if (!ok) return
          this.recorded.add(id)
          save.dirty()
          save.flush()
          if (mine()) this.broadcastSessions()
        })
    })
    // Remember the user's confirmed model and mode for the next session (allow all never is: INV-2).
    // The agent's `default` model is the absence of a choice: nothing saved, no `--model`.
    s.on('remember', (kind: 'mode' | 'model', value: string) => {
      // Plan is never remembered (the user, 2026-12-11): it stays a choice for the session in front of you.
      if (kind === 'mode') { if (value !== 'plan') void saveAgentSettings(AGENT, { mode: value }) }
      else void saveAgentSettings(AGENT, { model: value === 'default' || !validModel(value) ? undefined : value })
    })
    s.on('models', (values: string[]) => { void saveAgentSettings(AGENT, { models: values }) })
    s.on('drop_model', () => { void saveAgentSettings(AGENT, { model: undefined }) })
    s.on('exit', () => {
      save.flush()
      this.savers.delete(s)
      if (!s.gone) return
      if (s.resumeId) void markGone(s.resumeId)
      // The agent no longer has it: say so in place of the conversation and start a fresh session.
      if (this.sessions.get(s.cwd) !== s) return
      this.sessions.delete(s.cwd)
      if (this.current === s.cwd && this.spawnSession(s.cwd, { transcript: [{ k: 'note', id: newId(), text: GONE_TEXT }] })) this.hub.broadcast(this.helloMessage())
    })
  }

  /** The starting mode and model: the user's last confirmed picks, if still honoured. */
  private startSettings(): { mode: string, model: string | null } {
    const saved = loadAgentSettings(AGENT)
    const mode = isMode(saved.mode) && saved.mode !== 'plan' ? saved.mode : 'auto'
    let model: string | null = saved.model ?? null
    if (model && (!validModel(model) || model === 'default' || (saved.models && !saved.models.includes(model)))) {
      void saveAgentSettings(AGENT, { model: undefined })
      model = null
    }
    return { mode, model }
  }

  private spawnSession(cwd: string, o: { transcript?: Item[], resumeId?: string } = {}): ClaudeSession | null {
    const bin = findClaude()
    if (!bin) { this.setAgent('not-found'); return null }
    const s = new ClaudeSession({ cwd, bin, transcript: o.transcript, resumeId: o.resumeId, ...this.startSettings() })
    this.wire(s)
    this.sessions.set(cwd, s)
    s.start()
    return s
  }

  /** Resumes a recorded session with its saved chat shown. */
  private spawnResumed(cwd: string, id: string) {
    return this.spawnSession(cwd, { resumeId: id, transcript: restoreItems(loadTranscript(id)) })
  }

  /**
   * Respawns after a session ended (Start again, reopening, a sign-in): a session that reported its
   * id resumes with `--resume`, keeping its chat; one that never did starts fresh under the old chat.
   */
  private respawn(cwd: string, old: ClaudeSession) {
    if (old.sessionId && !old.gone) return this.spawnSession(cwd, { resumeId: old.sessionId, transcript: old.ownItems() })
    return this.spawnSession(cwd, { transcript: old.items })
  }

  /** 2b: a project with no live session resumes its most recent resumable one, else starts fresh. */
  private spawnFor(cwd: string, old?: ClaudeSession) {
    if (old) return this.respawn(cwd, old)
    const last = loadSessions(cwd).find(e => !e.gone)
    return last ? this.spawnResumed(cwd, last.id) : this.spawnSession(cwd)
  }

  /** INV-1: switching away from `cwd`'s project would hide a permission card the agent is waiting on. */
  private switchRefusal(cwd: string | null): string | null {
    const prev = this.currentSession()
    if (prev && prev.cwd !== cwd && prev.alive && (prev.busy || prev.cards.length > 0)) return `Claude is still working in ${prev.name}. Answer it or wait, then switch.`
    return null
  }

  /**
   * E02-REQ-11: New project. Refused before anything is created while Claude works or waits; a
   * folder made here whose open is refused anyway is removed again, so a retry is not "already exists".
   */
  async createAndOpenProject(name: unknown): Promise<string | null> {
    const busy = this.switchRefusal(null)
    if (busy) return busy
    const made = await createProject(name)
    if ('error' in made) return made.error
    const err = await this.openProject(made.path)
    if (err) { try { rmSync(made.path, { recursive: true, force: true }) } catch { /* left behind */ } }
    return err
  }

  /** Opens a folder as the current project and spawns its session. Returns a plain error message on failure. */
  async openProject(rawPath: unknown): Promise<string | null> {
    if (typeof rawPath !== 'string' || !rawPath.trim()) return 'Pick a folder.'
    let cwd: string
    try {
      cwd = realpathSync(expandPath(rawPath.trim()))
      if (!statSync(cwd).isDirectory()) return 'That is not a folder.'
    } catch {
      return 'That folder does not exist.'
    }
    const busy = this.switchRefusal(cwd)
    if (busy) return busy
    // E02-REQ-12: git is set up before the watcher starts, so its first look already sees a repository.
    const setup = await ensureGit(cwd)
    // The agent may have started working while git ran; git set up still says so.
    const busyNow = this.switchRefusal(cwd)
    if (busyNow) {
      if (setup) this.hub.broadcast({ t: 'notice', text: setup.notice })
      return busyNow
    }
    const prev = this.currentSession()
    if (prev && prev.cwd !== cwd && prev.alive) {
      prev.stop()
      this.sessions.delete(prev.cwd)
    }
    this.current = cwd
    changeWatcher.setRoot(cwd)
    const existing = this.sessions.get(cwd)
    if (!existing || !existing.alive) {
      // Show the project, but do not start an agent that cannot work.
      if (this.agent !== 'not-found' && this.agent !== 'signed-out') this.spawnFor(cwd, existing)
    }
    this.hub.broadcast(this.helloMessage())
    if (setup) this.hub.broadcast({ t: 'notice', text: setup.notice })
    return null
  }

  /** Start again: respawn in the same folder, keeping the transcript on screen. */
  restartSession(): string | null {
    const cur = this.current
    if (!cur) return 'Pick a project first.'
    const old = this.sessions.get(cur)
    if (old?.alive) return null
    if (!findClaude()) { this.setAgent('not-found'); return 'Claude Code was not found.' }
    if (old) this.respawn(cur, old)
    else this.spawnSession(cur)
    this.hub.broadcast(this.helloMessage())
    return null
  }

  /** Story 1's rule: never leave a session the agent is working in or waiting on (INV-1). */
  private idleOrRefuse(): string | null {
    const s = this.currentSession()
    if (s?.alive && (s.busy || s.cards.length > 0)) return `Claude is still working in ${s.name}. Answer it or wait, then switch.`
    return null
  }

  private replaceCurrent(start: (cwd: string) => ClaudeSession | null): string | null {
    const cwd = this.current
    if (!cwd) return 'Pick a project first.'
    if (this.agent === 'not-found' || this.agent === 'signed-out') return this.agent === 'not-found' ? 'Claude Code was not found.' : 'Sign in with Claude Code itself.'
    const busy = this.idleOrRefuse()
    if (busy) return busy
    if (!findClaude()) { this.setAgent('not-found'); return 'Claude Code was not found.' }
    const old = this.sessions.get(cwd)
    if (old) { old.stop(); this.sessions.delete(cwd) }
    if (!start(cwd)) return 'Claude Code was not found.'
    this.hub.broadcast(this.helloMessage())
    return null
  }

  /** E01-REQ-18: the current idle session stops and the picked one resumes with `--resume <id>`. */
  resumeSession(id: unknown): string | null {
    const cur = this.current
    if (!cur) return 'Pick a project first.'
    const entry = typeof id === 'string' ? loadSessions(cur).find(e => e.id === id) : undefined
    if (!entry) return 'That session is not in this project.'
    if (entry.gone) return GONE_TEXT
    const s = this.currentSession()
    if (s?.alive && s.sessionId === entry.id) {
      // Already the one showing: answer with a hello so the phone leaves the list.
      this.hub.broadcast(this.helloMessage())
      return null
    }
    return this.replaceCurrent(cwd => this.spawnResumed(cwd, entry.id))
  }

  /** A fresh session, recorded once it reports its id. */
  newSession(): string | null {
    return this.replaceCurrent(cwd => this.spawnSession(cwd))
  }

  /**
   * For tests and shutdown. SIGTERM is not waited for: every chat's save is queued now; the
   * promise settles once the saves are on disk.
   */
  stopAll(): Promise<void> {
    for (const sv of this.savers.values()) sv.flush()
    for (const s of this.sessions.values()) s.stop()
    this.sessions.clear()
    this.current = null
    changeWatcher.setRoot(null)
    return flushStore()
  }
}

/** The server's one session manager: the WebSocket, the API routes and shutdown use it. */
export const sessionManager = new SessionManager()
