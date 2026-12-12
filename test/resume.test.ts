// E01-REQ-17 and E01-REQ-18: record, auto-resume, resume, the gone path, new session; the remembered
// model and mode (the user's scope additions); INV-6 (no reads of the agent's own files).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { normalize } from '../server/utils/normalize'
import { ClaudeSession, CLAUDE_ARGS, claudeArgs, type Wire } from '../server/utils/session'
import { GONE_TEXT, sessionManager } from '../server/utils/sessions'
import { hub } from '../server/utils/hub'
import { loadAgentSettings, loadSessions, loadTranscript, recordSession, saveAgentSettings } from '../server/utils/store'

const FAKE = new URL('./fake-claude.mjs', import.meta.url).pathname
const saved = { dir: process.env.OMNOD_STATE_DIR, bin: process.env.OMNOD_CLAUDE }
const live: ClaudeSession[] = []

const until = async (cond: () => boolean, ms = 8000) => {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise(r => setTimeout(r, 10))
  }
}
const project = () => {
  const p = join(mkdtempSync(join(tmpdir(), 'omnod-res-')), 'proj')
  mkdirSync(p)
  return p
}

beforeEach(() => {
  process.env.OMNOD_STATE_DIR = mkdtempSync(join(tmpdir(), 'omnod-state-'))
  process.env.OMNOD_CLAUDE = FAKE
})
afterEach(async () => {
  for (const s of live.splice(0)) s.stop()
  await sessionManager.stopAll()
  process.env.OMNOD_STATE_DIR = saved.dir
  if (saved.bin === undefined) delete process.env.OMNOD_CLAUDE
  else process.env.OMNOD_CLAUDE = saved.bin
})

describe('normalize: the gone result', () => {
  it('maps "No conversation found" in an error result\'s errors to a gone candidate', () => {
    const ev = normalize({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['No conversation found with session ID: x'] })
    expect(ev).toEqual([{ type: 'result', outcome: 'gone', message: 'No conversation found with session ID: x', fallback: 'stopped' }])
  })
  it('review 1: a successful reply that mentions the phrase is an ordinary result', () => {
    expect(normalize({ type: 'result', subtype: 'success', is_error: false, result: 'It prints No conversation found with session ID: x' }))
      .toEqual([{ type: 'result', outcome: 'ok' }])
    expect(normalize({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'No conversation found with session ID: x' }))
      .toEqual([{ type: 'result', outcome: 'stopped', message: 'No conversation found with session ID: x' }])
  })
})

describe('spawn arguments', () => {
  it('adds --resume, --model and a saved mode; never --continue or --fork-session', () => {
    expect(claudeArgs()).toEqual(CLAUDE_ARGS)
    const a = claudeArgs({ mode: 'plan', model: 'haiku', resumeId: 'abc' })
    expect(a.slice(0, CLAUDE_ARGS.length - 1)).toEqual(CLAUDE_ARGS.slice(0, -1))
    expect(a.join(' ')).toContain('--permission-mode plan --model haiku --resume abc')
    expect(claudeArgs({ mode: 'bypassPermissions' })).toEqual(CLAUDE_ARGS)
    expect(a).not.toContain('--continue')
    expect(a).not.toContain('--fork-session')
  })
})

describe('ClaudeSession resume', () => {
  it('reports its id once from the first init, then resumes under the same id and remembers', async () => {
    const cwd = project()
    const s = new ClaudeSession({ cwd, bin: FAKE }); live.push(s)
    const ids: string[] = []
    s.on('session', (id: string) => ids.push(id))
    s.start()
    s.prompt('banana')
    await until(() => !s.busy && ids.length > 0)
    s.prompt('say ok')
    await until(() => !s.busy)
    expect(ids).toHaveLength(1)

    const r = new ClaudeSession({ cwd, bin: FAKE, resumeId: ids[0] }); live.push(r)
    r.on('session', (id: string) => ids.push(id))
    expect(r.sessionId).toBe(ids[0])
    r.start()
    // Review 4: a resumed session takes no prompt until the agent has answered initialize.
    expect(r.starting).toBe(true)
    expect(r.prompt('too early')).toBe(false)
    expect(r.items).toEqual([])
    await until(() => !r.starting)
    r.prompt('what did I ask before?')
    await until(() => !r.busy)
    expect((r.items.at(-1) as any).text).toBe('You asked: banana')
    expect(ids).toHaveLength(1)
  })

  it('gone: no error card, no ended line, the session is marked gone', async () => {
    const s = new ClaudeSession({ cwd: project(), bin: FAKE, resumeId: 'no-such-session' }); live.push(s)
    const wire: Wire[] = []
    s.on('wire', (w: Wire) => wire.push(w))
    s.start()
    await until(() => s.ended)
    expect(s.gone).toBe(true)
    expect(s.items).toEqual([])
  })
})

describe('sessions: record, auto-resume, resume, new (E01-REQ-17/18)', () => {
  it('records a session, auto-resumes it with its saved chat after a restart', async () => {
    const p = project()
    expect(await sessionManager.openProject(p)).toBeNull()
    const s = sessionManager.currentSession()!
    s.prompt('banana\nsecond line')
    await until(() => !s.busy && sessionManager.sessionList().length === 1)
    const [e] = sessionManager.sessionList()
    expect(e!.label).toBe('banana')
    expect(e!.id).toBe(s.sessionId)
    await until(() => loadTranscript(e!.id).some(i => i.k === 'agent'))

    await sessionManager.stopAll() // "restart": nothing in memory
    expect(await sessionManager.openProject(p)).toBeNull()
    const r = sessionManager.currentSession()!
    expect(r.resumeId).toBe(e!.id)
    expect(r.items.map(i => i.k)).toEqual(['user', 'agent'])
    expect((r.items[0] as any).text).toBe('banana\nsecond line')
    await until(() => !r.starting)
    r.prompt('what did I ask before?')
    await until(() => !r.busy)
    expect((r.items.at(-1) as any).text).toBe('You asked: banana\nsecond line')
    expect(loadSessions(p)).toHaveLength(1)
    await until(() => loadTranscript(e!.id).length === 4)
  })

  it('auto-resume of a gone session says so and starts fresh; the entry is marked gone', async () => {
    const p = project()
    recordSession(p, { id: 'vanished', started: 1, lastActive: 1, label: 'old' })
    expect(await sessionManager.openProject(p)).toBeNull()
    await until(() => sessionManager.currentSession()?.resumeId === undefined && !!sessionManager.currentSession()?.alive)
    const s = sessionManager.currentSession()!
    expect(s.items.map(i => (i as any).text)).toEqual([GONE_TEXT])
    expect(loadSessions(p)[0]!.gone).toBe(true)
    expect(sessionManager.resumeSession('vanished')).toBe(GONE_TEXT)
    s.prompt('hello there')
    await until(() => !s.busy && sessionManager.sessionList().length === 2)
    expect(sessionManager.sessionList()[0]!.label).toBe('hello there')
  })

  it('resume and new session are refused while busy, then work when idle', async () => {
    const p = project()
    await sessionManager.openProject(p)
    const a = sessionManager.currentSession()!
    a.prompt('first one')
    await until(() => !a.busy && sessionManager.sessionList().length === 1)
    expect(sessionManager.newSession()).toBeNull()
    const b = sessionManager.currentSession()!
    expect(b).not.toBe(a)
    expect(b.items).toEqual([])
    b.prompt('write hello.txt')
    await until(() => b.cards.length > 0)
    expect(sessionManager.sessionList()).toHaveLength(2)
    expect(sessionManager.resumeSession(a.sessionId)).toMatch(/still working/)
    expect(sessionManager.newSession()).toMatch(/still working/)
    b.answerPermission(b.cards[0]!.id, false)
    await until(() => !b.busy)
    expect(sessionManager.resumeSession('not-listed')).toBe('That session is not in this project.')
    expect(sessionManager.resumeSession(a.sessionId)).toBeNull()
    const c = sessionManager.currentSession()!
    expect(c.resumeId).toBe(a.sessionId)
    expect((c.items[0] as any).text).toBe('first one')
    // Review 5: the one already showing is kept, and the phone still gets a hello.
    const got: any[] = []
    hub.add({ id: 'test-peer', send: (d: string) => got.push(JSON.parse(d)) })
    try {
      expect(sessionManager.resumeSession(a.sessionId)).toBeNull()
      expect(sessionManager.currentSession()).toBe(c)
      expect(got.some(m => m.t === 'hello' && m.sessionId === a.sessionId)).toBe(true)
    } finally { hub.remove('test-peer') }
  })

  it('review 1: a resumed session whose reply mentions "No conversation found" stays good', async () => {
    const p = project()
    await sessionManager.openProject(p)
    const a = sessionManager.currentSession()!
    a.prompt('first one')
    await until(() => !a.busy && sessionManager.sessionList().length === 1)
    const id = a.sessionId!
    await sessionManager.stopAll()
    await sessionManager.openProject(p)
    const r = sessionManager.currentSession()!
    await until(() => !r.starting)
    r.prompt('noconv')
    await until(() => !r.busy)
    r.prompt('noconv-error')
    await until(() => !r.busy)
    expect(r.gone).toBe(false)
    expect(r.alive).toBe(true)
    expect(loadSessions(p)[0]!.gone).toBeUndefined()
    await until(() => loadTranscript(id).length >= 4)
  })

  it('review 2: viewing or stopping a session does not make it the newest', async () => {
    const p = project()
    recordSession(p, { id: 'other', started: 1, lastActive: 1, label: 'other' })
    await sessionManager.openProject(p) // resumes "other": the fake does not know it, so it is gone and a fresh one starts
    await until(() => !!sessionManager.currentSession()?.alive && !sessionManager.currentSession()!.resumeId)
    const a = sessionManager.currentSession()!
    a.prompt('first one')
    await until(() => !a.busy && sessionManager.sessionList().length === 2)
    const before = loadSessions(p).find(e => e.id === a.sessionId)!.lastActive
    await sessionManager.stopAll()
    await sessionManager.openProject(p)
    const r = sessionManager.currentSession()!
    await until(() => !r.starting)
    await sessionManager.stopAll()
    await new Promise(res => setTimeout(res, 100))
    expect(loadSessions(p).find(e => e.id === a.sessionId)!.lastActive).toBe(before)
  })

  it('review 3: Start again after a crash resumes the same session with its chat', async () => {
    const p = project()
    await sessionManager.openProject(p)
    const a = sessionManager.currentSession()!
    a.prompt('banana')
    await until(() => !a.busy && sessionManager.sessionList().length === 1)
    a.prompt('crash please')
    await until(() => a.ended)
    expect(sessionManager.restartSession()).toBeNull()
    const b = sessionManager.currentSession()!
    expect(b.resumeId).toBe(a.sessionId)
    expect(b.items.map(i => i.k)).toEqual(['user', 'agent', 'user', 'agent', 'error'])
    await until(() => !b.starting)
    b.prompt('what did I ask before?')
    await until(() => !b.busy)
    expect((b.items.at(-1) as any).text).toBe('You asked: banana')
    expect(sessionManager.sessionList()).toHaveLength(1)
  })

  it('review 6: a new id mid-run is a new entry that starts at that prompt', async () => {
    const p = project()
    await sessionManager.openProject(p)
    const a = sessionManager.currentSession()!
    a.prompt('banana')
    await until(() => !a.busy && sessionManager.sessionList().length === 1)
    const first = a.sessionId!
    a.prompt('/clear')
    await until(() => !a.busy && sessionManager.sessionList().length === 2)
    const second = a.sessionId!
    expect(second).not.toBe(first)
    expect(sessionManager.sessionList().find(e => e.id === second)!.label).toBe('/clear')
    expect(loadTranscript(first).map(i => i.text)).toEqual(['banana', 'ok'])
    await until(() => loadTranscript(second).length === 2)
    expect(loadTranscript(second)[0]).toMatchObject({ k: 'user', text: '/clear' })
  })

  it('review 9: no transcript file for a session that never got into the list', async () => {
    await sessionManager.openProject(project())
    const a = sessionManager.currentSession()!
    a.prompt('question please') // the fake reports no id for this turn
    await until(() => a.cards.length > 0)
    a.answerQuestion(a.cards[0]!.id, { 'Which colour?': 'Red' })
    await until(() => !a.busy)
    await sessionManager.stopAll()
    const dir = join(process.env.OMNOD_STATE_DIR!, 'transcripts')
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([])
  })
})

describe('remembered model and mode (the user, 2026-12-11)', () => {
  it('saves the confirmed model and mode, never allow all, and starts the next session with them', async () => {
    const p = project()
    const out = join(mkdtempSync(join(tmpdir(), 'omnod-args-')), 'args.json')
    process.env.FAKE_CLAUDE_ARGS_OUT = out
    try {
      await sessionManager.openProject(p)
      const s = sessionManager.currentSession()!
      await until(() => s.models.length > 0)
      s.setModel('haiku')
      s.setMode('acceptEdits')
      s.setAllowAll(true)
      await until(() => s.model === 'haiku' && s.mode === 'acceptEdits')
      await until(() => loadAgentSettings('claude').mode === 'acceptEdits')
      // Plan is never remembered: the saved mode stays the last other one.
      s.setMode('plan')
      await until(() => s.mode === 'plan')
      await new Promise(r => setTimeout(r, 200))
      expect(loadAgentSettings('claude')).toMatchObject({ model: 'haiku', mode: 'acceptEdits' })
      expect(JSON.stringify(loadAgentSettings('claude'))).not.toMatch(/allow/i)

      expect(sessionManager.newSession()).toBeNull()
      const n = sessionManager.currentSession()!
      expect(n.allowAll).toBe(false)
      expect(n.model).toBe('haiku')
      expect(n.mode).toBe('acceptEdits')
      await until(() => existsSync(out) && JSON.parse(readFileSync(out, 'utf8')).args.includes('--model'))
      const args: string[] = JSON.parse(readFileSync(out, 'utf8')).args
      expect(args.join(' ')).toContain('--permission-mode acceptEdits --model haiku')
    } finally {
      delete process.env.FAKE_CLAUDE_ARGS_OUT
    }
  })

  it('review 7: picking the default model saves no model; an unsafe saved model is ignored', async () => {
    await sessionManager.openProject(project())
    const s = sessionManager.currentSession()!
    await until(() => s.models.length > 0)
    s.setModel('haiku')
    await until(() => loadAgentSettings('claude').model === 'haiku')
    s.setModel('default')
    await until(() => s.model === 'default')
    await until(() => loadAgentSettings('claude').model === undefined)
    saveAgentSettings('claude', { model: '--dangerously-skip-permissions', models: undefined })
    expect(claudeArgs({ model: '--dangerously-skip-permissions' })).toEqual(CLAUDE_ARGS)
    expect(sessionManager.newSession()).toBeNull()
    expect(sessionManager.currentSession()!.model).toBeNull()
    expect(loadAgentSettings('claude').model).toBeUndefined()
  })

  it('an unoffered saved mode falls back to auto; a model the agent dropped is forgotten', async () => {
    saveAgentSettings('claude', { mode: 'bypassPermissions', model: 'gone-model' })
    await sessionManager.openProject(project())
    const s = sessionManager.currentSession()!
    expect(s.mode).toBe('auto')
    await until(() => s.models.length > 0)
    expect(s.model).toBeNull()
    await until(() => loadAgentSettings('claude').model === undefined)
    // Next time the cached list catches it before spawning.
    saveAgentSettings('claude', { model: 'gone-model' })
    expect(sessionManager.newSession()).toBeNull()
    expect(sessionManager.currentSession()!.model).toBeNull()
    expect(loadAgentSettings('claude').model).toBeUndefined()
  })
})

describe('INV-6: Omnod never opens the agent\'s own files', () => {
  it('no server source names ~/.claude or the agent\'s session store', () => {
    const root = new URL('../server/', import.meta.url).pathname
    const files: string[] = []
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.(ts|mjs|js)$/.test(f)) files.push(p)
      }
    }
    walk(root)
    expect(files.length).toBeGreaterThan(5)
    for (const f of files) {
      const src = readFileSync(f, 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')
      expect(src, f).not.toMatch(/['"`/]\.claude\b|\.jsonl\b|claude\/projects/)
    }
  })
})
