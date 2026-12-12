import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClaudeSession, CLAUDE_ARGS, HAND_EDIT_QUIET_MS, restoreItems, type Item, type Wire } from '../server/utils/session'

const FAKE = new URL('./fake-claude.mjs', import.meta.url).pathname
const live: ClaudeSession[] = []

function make() {
  const cwd = mkdtempSync(join(tmpdir(), 'omnod-proj-'))
  const s = new ClaudeSession({ cwd, bin: FAKE })
  const wire: Wire[] = []
  s.on('wire', (w: Wire) => wire.push(w))
  live.push(s)
  s.start()
  return { s, cwd, wire }
}

const until = async (cond: () => boolean, ms = 8000) => {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise(r => setTimeout(r, 10))
  }
}

afterEach(() => { for (const s of live.splice(0)) s.stop() })

describe('ClaudeSession against the fake CLI', () => {
  it('spawns with the spike arguments and an unchanged env (INV-6)', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'omnod-args-')), 'args.json')
    process.env.FAKE_CLAUDE_ARGS_OUT = out
    process.env.FAKE_ENV_MARKER = 'kept'
    try {
      make()
      await until(() => existsSync(out))
      const got = JSON.parse(readFileSync(out, 'utf8'))
      expect(got.args).toEqual(CLAUDE_ARGS)
      expect(got.args).not.toContain('--model')
      expect(got.hasKey).toBe(false)
      expect(got.marker).toBe('kept')
    } finally {
      delete process.env.FAKE_CLAUDE_ARGS_OUT
      delete process.env.FAKE_ENV_MARKER
    }
  })

  it('streams a reply, skipping malformed lines', async () => {
    const { s, wire } = make()
    expect(s.prompt('say ok')).toBe(true)
    await until(() => !s.busy)
    expect(s.items.map(i => i.k)).toEqual(['user', 'agent'])
    expect((s.items[1] as any).text).toBe('ok')
    expect(wire.some(w => w.t === 'delta')).toBe(true)
  })

  it('change cards: live while their turn runs, frozen at its end; frozen at once between turns', async () => {
    const { s, wire } = make()
    s.prompt('waitstop')
    await until(() => s.cards.length === 1)
    expect(s.noteChange('a.ts', { add: 1, del: 0 })).toBe(true)
    expect(s.items.at(-1)).toMatchObject({ k: 'change', path: 'a.ts', live: true })
    expect(s.noteChange('a.ts', { add: 3, del: 1 })).toBe(false)
    s.answerPermission(s.cards[0]!.id, true)
    await until(() => !s.busy)
    const card = s.items.find(i => i.k === 'change')!
    expect(card).toEqual({ k: 'change', id: card.id, path: 'a.ts', add: 3, del: 1 })
    expect(wire.find(w => w.t === 'freeze')).toEqual({ t: 'freeze', id: card.id, add: 3, del: 1 })
    // The freeze comes before busy:false, so a saved transcript has the counts.
    expect(wire.findIndex(w => w.t === 'freeze')).toBeLessThan(wire.findLastIndex(w => w.t === 'busy'))
    // Later changes never move a frozen card: an edit after its turn gets a card of its own.
    expect(s.noteChange('a.ts', { add: 9, del: 9 })).toBe(true)
    expect(card).toMatchObject({ add: 3, del: 1 })
    expect(s.items.at(-1)).toMatchObject({ k: 'change', path: 'a.ts', add: 9, del: 9 })
    // The same burst of edits between turns keeps that one card.
    expect(s.noteChange('a.ts', { add: 10, del: 9 })).toBe(false)
    // A hand edit between turns: frozen at once.
    s.noteChange('b.bin', { add: 0, del: 0, binary: true })
    expect(s.items.at(-1)).toMatchObject({ k: 'change', path: 'b.bin', add: 0, del: 0, binary: true })
    expect((s.items.at(-1) as any).live).toBeUndefined()
  })

  it('freezes after one poll, from the Changes list, keeping the last known counts for a file no longer listed', async () => {
    const { s, wire } = make()
    let polled = false
    s.settle = async () => { await new Promise(r => setTimeout(r, 30)); polled = true }
    s.countsFor = p => (polled && p === 'a.ts' ? { add: 7, del: 2 } : null)
    s.prompt('waitstop')
    await until(() => s.cards.length === 1)
    s.noteChange('a.ts', { add: 1, del: 0 })
    s.noteChange('gone.ts', { add: 1, del: 0 })
    s.seeCounts([{ path: 'gone.ts', add: 5, del: 4 }])
    s.answerPermission(s.cards[0]!.id, true)
    await until(() => wire.filter(w => w.t === 'freeze').length === 2)
    expect(s.items.filter(i => i.k === 'change').map(({ id, ...i }) => i)).toEqual([
      { k: 'change', path: 'a.ts', add: 7, del: 2 },
      { k: 'change', path: 'gone.ts', add: 5, del: 4 },
    ])
  })

  it('allow: waits for the tap, then the file is written', async () => {
    const { s, cwd } = make()
    s.prompt('write hello.txt')
    await until(() => s.cards.length === 1)
    const card = s.cards[0]
    expect(card).toMatchObject({ kind: 'permission', tool: 'Write', summary: 'hello.txt' })
    await new Promise(r => setTimeout(r, 150))
    expect(existsSync(join(cwd, 'hello.txt'))).toBe(false) // INV-1: nothing happens before the tap
    expect(s.busy).toBe(true)
    expect(s.answerPermission(card.id, true)).toBe(true)
    await until(() => !s.busy)
    expect(readFileSync(join(cwd, 'hello.txt'), 'utf8')).toBe('hi')
    expect(s.items.map(i => i.k === 'step' ? i.text : i.k)).toEqual(['user', '▸ Write hello.txt', 'allowed: Write hello.txt', 'agent'])
    expect(s.answerPermission(card.id, true)).toBe(false) // answered once only
  })

  it('deny: nothing is written and the agent carries on', async () => {
    const { s, cwd } = make()
    s.prompt('write denied.txt')
    await until(() => s.cards.length === 1)
    s.answerPermission(s.cards[0].id, false)
    await until(() => !s.busy)
    expect(existsSync(join(cwd, 'hello.txt'))).toBe(false)
    const last = s.items[s.items.length - 1] as any
    expect(last.k).toBe('agent')
    expect(last.text).toMatch(/refused/)
  })

  it('question: the answer goes back and the agent continues', async () => {
    const { s } = make()
    s.prompt('ask me a question')
    await until(() => s.cards.length === 1)
    const card = s.cards[0]
    expect(card).toMatchObject({ kind: 'question', questions: [{ question: 'Which colour?', options: [{ label: 'Red' }, { label: 'Blue' }] }] })
    s.answerQuestion(card.id, { 'Which colour?': 'Blue', 'Not asked': 'x' })
    await until(() => !s.busy)
    const last = s.items[s.items.length - 1] as any
    expect(last.text).toBe('You said {"Which colour?":"Blue"}')
  })

  it('interrupted result: a quiet stopped line after the late deltas, not an error', async () => {
    const { s } = make()
    s.prompt('stop this')
    expect(s.interrupt()).toBe(true)
    await until(() => !s.busy)
    expect(s.items.map(i => i.k)).toEqual(['user', 'agent', 'stopped'])
    expect(s.alive).toBe(true)
    expect(s.items.some(i => i.k === 'error')).toBe(false)
  })

  it('error_during_execution without an interrupt is an error note, not stopped', async () => {
    const { s } = make()
    s.prompt('stop this')
    await until(() => !s.busy)
    const last = s.items[s.items.length - 1] as any
    expect(last).toMatchObject({ k: 'note', tone: 'error', text: 'The turn ended with an error.' })
    expect(s.items.some(i => i.k === 'stopped')).toBe(false)
    expect(s.interrupt()).toBe(false) // idle: nothing to stop
  })

  it('a prompt that could not be sent leaves nothing in the chat', async () => {
    const { s, wire } = make()
    expect(s.prompt('say ok')).toBe(true)
    await until(() => !s.busy)
    const before = s.items.length
    // The agent's stdin closed while the process still counts as alive.
    ;(s as any).proc.stdin.destroy()
    wire.length = 0
    expect(s.prompt('lost')).toBe(false)
    expect(s.items).toHaveLength(before)
    expect(s.busy).toBe(false)
    expect(wire.some(w => w.t === 'item')).toBe(false)
  })

  it('crash mid-turn: error card with the last stderr line', async () => {
    const { s, wire } = make()
    s.prompt('crash now')
    await until(() => s.ended)
    const err = s.items[s.items.length - 1] as any
    expect(err).toMatchObject({ k: 'error', title: 'Session ended', detail: 'Error: something broke' })
    expect(s.busy).toBe(false)
    expect(wire.some(w => w.t === 'ended')).toBe(true)
    expect(s.prompt('again')).toBe(false)
  })

  it('crash with a card pending: error card, card cleared', async () => {
    const { s, wire } = make()
    s.prompt('write hello.txt')
    await until(() => s.cards.length === 1)
    process.kill(s.pid!, 'SIGKILL')
    await until(() => s.ended)
    expect(s.cards).toHaveLength(0)
    expect(wire.some(w => w.t === 'card_done')).toBe(true)
    expect(s.items[s.items.length - 1].k).toBe('error')
  })

  it('exit while idle: a quiet ended line', async () => {
    const { s } = make()
    await new Promise(r => setTimeout(r, 100))
    process.kill(s.pid!, 'SIGTERM')
    await until(() => s.ended)
    expect(s.items[s.items.length - 1].k).toBe('ended')
  })

  it('Start again keeps the transcript in the same folder', async () => {
    const { s, cwd } = make()
    s.prompt('crash now')
    await until(() => s.ended)
    const again = new ClaudeSession({ cwd, bin: FAKE, transcript: s.items })
    live.push(again)
    again.start()
    again.prompt('say ok')
    await until(() => !again.busy && again.items.length > s.items.length + 1)
    expect(again.cwd).toBe(cwd)
    expect(again.items[0]).toEqual(s.items[0])
  })

  it('a tool step runs until its result lands on it; an error is marked (T1, T3, T4)', async () => {
    const { s, wire } = make()
    s.prompt('bash')
    await until(() => s.items.some(i => i.k === 'step'))
    const step = s.items.find((i): i is Extract<Item, { k: 'step' }> => i.k === 'step')!
    expect(step.text).toBe('▸ Bash set -e')
    expect(step.tool).toEqual({ name: 'Bash', input: 'set -e\ncd src\nls -la\necho done\nexit 0', running: true })
    await until(() => !s.busy)
    expect(step.tool).toEqual({ name: 'Bash', input: 'set -e\ncd src\nls -la\necho done\nexit 0', output: 'total 0\na.ts\nb.ts\ndone' })
    expect(wire.filter(w => w.t === 'step_out')).toEqual([{ t: 'step_out', id: step.id, output: 'total 0\na.ts\nb.ts\ndone' }])

    s.prompt('bash-error')
    await until(() => !s.busy && s.items.filter(i => i.k === 'step').length === 2)
    const bad = s.items.filter((i): i is Extract<Item, { k: 'step' }> => i.k === 'step')[1]!
    expect(bad.tool).toMatchObject({ output: 'Exit code 2\nls: cannot access: No such file', error: true })
  })

  it('a step that never gets a result stops running at its turn\'s end', async () => {
    const { s, wire } = make()
    s.prompt('bash-never')
    await until(() => !s.busy && s.items.some(i => i.k === 'step'))
    const step = s.items.find((i): i is Extract<Item, { k: 'step' }> => i.k === 'step')!
    expect(step.tool).toEqual({ name: 'Bash', input: 'set -e\ncd src\nls -la\necho done\nexit 0' })
    expect(wire.filter(w => w.t === 'step_out')).toEqual([{ t: 'step_out', id: step.id }])
  })

  it('restores step details from a saved chat; older steps without them stay plain (T5)', () => {
    const [old, full, running, junk] = restoreItems([
      { k: 'step', text: '▸ Bash ls' },
      { k: 'step', text: '▸ Bash ls', tool: { name: 'Bash', input: 'ls', output: 'a', error: true, cut: true } },
      { k: 'step', text: '▸ Bash ls', tool: { name: 'Bash', input: 'ls', running: true } },
      { k: 'step', text: '▸ Bash ls', tool: { name: 5, input: 'ls' } },
    ])
    expect(old).toEqual({ k: 'step', id: old!.id, text: '▸ Bash ls' })
    expect((full as any).tool).toEqual({ name: 'Bash', input: 'ls', output: 'a', error: true, cut: true })
    expect((running as any).tool).toEqual({ name: 'Bash', input: 'ls' })
    expect((junk as any).tool).toBeUndefined()
    // Oversized saved text is capped again on load.
    const [big] = restoreItems([{ k: 'step', text: 'x', tool: { name: 'Bash', input: 'i', output: 'o\n'.repeat(5000) } }])
    expect((big as any).tool.output.split('\n')).toHaveLength(200)
    expect((big as any).tool.cut).toBe(true)
  })

  it('signed-out wording raises signed_out', async () => {
    const { s, wire } = make()
    s.prompt('signout')
    await until(() => !s.busy)
    expect(wire.some(w => w.t === 'signed_out')).toBe(true)
  })
})

// Story 3.3: the agent hears about hand edits only while it works, after the saves are quiet for
// about 10 s; idle, the note waits for the next message. Never a turn of its own.
describe('the hand-edit note (fake timers, fake CLI)', () => {
  /** Polls without setTimeout (it is faked here). */
  const settle = async (cond: () => boolean, ms = 8000) => {
    const end = Date.now() + ms
    while (!cond()) {
      if (Date.now() > end) throw new Error('timed out')
      await new Promise(r => setImmediate(r))
    }
  }
  const userOut = () => join(mkdtempSync(join(tmpdir(), 'omnod-user-')), 'user.json')
  const told = (s: ClaudeSession) => s.items.filter(i => i.k === 'step' && i.text.startsWith('told Claude')).map(i => (i as any).text)
  afterEach(() => { vi.useRealTimers(); delete process.env.FAKE_CLAUDE_USER_OUT })

  it('mid-turn: two saves 3 s apart, then 10 s quiet: one note naming both reaches the agent', async () => {
    const out = userOut()
    process.env.FAKE_CLAUDE_USER_OUT = out
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { s } = make()
    await settle(() => s.models.length > 0)
    s.prompt('long')
    await settle(() => existsSync(out) && readFileSync(out, 'utf8').includes('long'))
    s.noteHandEdit('a.ts')
    vi.advanceTimersByTime(3000)
    s.noteHandEdit('b.ts')
    vi.advanceTimersByTime(HAND_EDIT_QUIET_MS - 1)
    expect(told(s)).toEqual([])
    vi.advanceTimersByTime(1)
    expect(told(s)).toEqual(['told Claude: edited by hand a.ts, b.ts'])
    await settle(() => readFileSync(out, 'utf8').includes('b.ts'))
    const sent = JSON.parse(readFileSync(out, 'utf8'))
    expect(sent).toMatch(/a\.ts, b\.ts/)
    // Joined to the running turn (as the real CLI does): still one turn, still busy.
    expect(s.busy).toBe(true)
    expect(s.pendingHandEdits).toEqual([])
    s.interrupt()
    await settle(() => !s.busy)
  })

  it('the agent ends first: the note waits for the next message, which carries it', async () => {
    const out = userOut()
    process.env.FAKE_CLAUDE_USER_OUT = out
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { s } = make()
    await settle(() => s.models.length > 0)
    s.prompt('long')
    await settle(() => existsSync(out))
    s.noteHandEdit('a.ts')
    s.interrupt()
    await settle(() => !s.busy)
    vi.advanceTimersByTime(HAND_EDIT_QUIET_MS * 3)
    expect(told(s)).toEqual([])
    expect(s.pendingHandEdits).toEqual(['a.ts'])
    expect(s.prompt('say ok')).toBe(true)
    await settle(() => readFileSync(out, 'utf8').includes('say ok'))
    const content = JSON.parse(readFileSync(out, 'utf8'))
    expect(content[0].text).toMatch(/edited these files by hand.*a\.ts/)
    expect(content[1]).toEqual({ type: 'text', text: 'say ok' })
    expect(told(s)).toEqual(['told Claude: edited by hand a.ts'])
    expect(s.pendingHandEdits).toEqual([])
  })

  it('idle: no turn starts; the next message carries the note', async () => {
    const out = userOut()
    process.env.FAKE_CLAUDE_USER_OUT = out
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { s, wire } = make()
    await settle(() => s.models.length > 0)
    s.noteHandEdit('src/x.ts')
    vi.advanceTimersByTime(HAND_EDIT_QUIET_MS * 3)
    expect(existsSync(out)).toBe(false)
    expect(s.busy).toBe(false)
    expect(wire.some(w => w.t === 'busy')).toBe(false)
    s.prompt('say ok')
    await settle(() => existsSync(out))
    const content = JSON.parse(readFileSync(out, 'utf8'))
    expect(content.map((c: any) => c.type)).toEqual(['text', 'text'])
    expect(content[0].text).toMatch(/src\/x\.ts/)
    await settle(() => !s.busy)
  })
})
