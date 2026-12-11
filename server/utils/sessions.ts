// One live session per project folder, in memory. The alpha shows one agent: the current project's.
import { statSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, resolve } from 'node:path'
import { findClaude, probeAgent, type AgentState } from './claude'
import { ClaudeSession, type Wire } from './session'
import { hub } from './hub'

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
    if (spawnSession(current, sessions.get(current)?.items)) hub.broadcast(helloMessage())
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

export function helloMessage() {
  const s = currentSession()
  return {
    t: 'hello',
    agent,
    project: current ? { name: basename(current) || current, path: current } : null,
    ...(s ? s.snapshot() : { items: [], cards: [], busy: false, ended: false, info: null }),
  }
}

function wire(s: ClaudeSession) {
  s.on('wire', (w: Wire) => {
    if (w.t === 'signed_out') { setAgent('signed-out'); return }
    if (sessions.get(s.cwd) === s && current === s.cwd) hub.broadcast(w)
  })
}

function spawnSession(cwd: string, transcript?: ClaudeSession['items']): ClaudeSession | null {
  const bin = findClaude()
  if (!bin) { setAgent('not-found'); return null }
  const s = new ClaudeSession({ cwd, bin, transcript })
  wire(s)
  sessions.set(cwd, s)
  s.start()
  return s
}

export function expandPath(p: string) {
  if (p === '~') return homedir()
  if (p.startsWith('~/')) return resolve(homedir(), p.slice(2))
  return resolve(p)
}

/** Opens a folder as the current project and spawns its session. Returns a plain error message on failure. */
export function openProject(rawPath: unknown): string | null {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return 'Pick a folder.'
  let cwd: string
  try {
    cwd = realpathSync(expandPath(rawPath.trim()))
    if (!statSync(cwd).isDirectory()) return 'That is not a folder.'
  } catch {
    return 'That folder does not exist.'
  }
  const prev = currentSession()
  if (prev && prev.cwd !== cwd && prev.alive) {
    // INV-1: switching away would hide a permission card the agent is waiting on.
    if (prev.busy || prev.cards.length > 0) return `Claude is still working in ${prev.name}. Answer it or wait, then switch.`
    prev.stop()
    sessions.delete(prev.cwd)
  }
  current = cwd
  const existing = sessions.get(cwd)
  if (!existing || !existing.alive) {
    // Show the project, but do not start an agent that cannot work.
    if (agent !== 'not-found' && agent !== 'signed-out') spawnSession(cwd, existing?.items)
  }
  hub.broadcast(helloMessage())
  return null
}

/** Start again: respawn in the same folder, keeping the transcript on screen. */
export function restartSession(): string | null {
  if (!current) return 'Pick a project first.'
  const old = sessions.get(current)
  if (old?.alive) return null
  if (!findClaude()) { setAgent('not-found'); return 'Claude Code was not found.' }
  spawnSession(current, old?.items)
  hub.broadcast(helloMessage())
  return null
}

/** For tests and shutdown. */
export function stopAll() {
  for (const s of sessions.values()) s.stop()
  sessions.clear()
  current = null
}
