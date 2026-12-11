// Story 1.2, steer the session: init info, mode, model, stop, allow all, attachments, slash commands.
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { normalize } from '../server/utils/normalize'
import { ClaudeSession, CLAUDE_ARGS, type Wire } from '../server/utils/session'

const FAKE = new URL('./fake-claude.mjs', import.meta.url).pathname
const live: ClaudeSession[] = []

function make(cwd = mkdtempSync(join(tmpdir(), 'omnod-steer-'))) {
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
const ready = (s: ClaudeSession) => until(() => s.models.length > 0)

afterEach(() => {
  for (const s of live.splice(0)) s.stop()
  delete process.env.FAKE_CLAUDE_REFUSE_MODE
  delete process.env.FAKE_CLAUDE_USER_OUT
})

describe('normalize: control responses (INV-6)', () => {
  it('keeps only commands, models and the mode from the initialize response', () => {
    const evs = normalize({
      type: 'control_response',
      response: {
        subtype: 'success', request_id: 'init',
        response: {
          commands: [{ name: 'review', description: 'Review', argumentHint: '<pr>', builtin: true, extra: 'x' }],
          models: [{ value: 'haiku', resolvedModel: 'claude-haiku', displayName: 'Haiku', description: 'Fast', supportsEffort: true }],
          current_permission_mode: 'auto',
          account: { email: 'secret@example.com' },
          stored_login_organization_uuid: 'org-secret',
        },
      },
    })
    expect(evs).toEqual([{
      type: 'init_info',
      commands: [{ name: 'review', description: 'Review', argumentHint: '<pr>' }],
      models: [{ value: 'haiku', displayName: 'Haiku', description: 'Fast' }],
      mode: 'auto',
    }])
    expect(JSON.stringify(evs)).not.toMatch(/secret/)
  })

  it('maps other control responses to control_result', () => {
    expect(normalize({ type: 'control_response', response: { subtype: 'success', request_id: 'mode-1', response: { mode: 'plan' } } }))
      .toEqual([{ type: 'control_result', requestId: 'mode-1', ok: true, value: 'plan' }])
    expect(normalize({ type: 'control_response', response: { subtype: 'error', request_id: 'model-2', error: "Model 'x' not found", model: 'claude-haiku' } }))
      .toEqual([{ type: 'control_result', requestId: 'model-2', ok: false, error: "Model 'x' not found" }])
  })

  it('reads the mode from system init and status lines', () => {
    expect(normalize({ type: 'system', subtype: 'init', model: 'm', permissionMode: 'plan', session_id: 's' }))
      .toEqual([{ type: 'init', sessionId: 's', model: 'm', mode: 'plan' }])
    expect(normalize({ type: 'system', subtype: 'status', status: null, permissionMode: 'acceptEdits' }))
      .toEqual([{ type: 'mode', mode: 'acceptEdits' }])
  })
})

describe('steering against the fake CLI', () => {
  it('E01-REQ-11: spawns with --permission-mode auto and shows auto; the account is never kept (INV-6)', async () => {
    expect(CLAUDE_ARGS.slice(-2)).toEqual(['--permission-mode', 'auto'])
    const { s, wire } = make()
    expect(s.info().mode).toBe('auto')
    await ready(s)
    const info = s.info()
    expect(info).toMatchObject({ mode: 'auto', allowAll: false, model: null })
    expect(info.commands.map(c => c.name)).toEqual(['review', 'compact', 'cost'])
    expect(info.models.map(m => m.value)).toEqual(['default', 'haiku', 'broken'])
    const everything = JSON.stringify({ snap: s.snapshot(), wire })
    expect(everything).not.toMatch(/secret|org-uuid|subscriptionType|resolvedModel/)
  })

  it('E01-REQ-12: switching to plan applies once the CLI confirms', async () => {
    const { s, wire } = make()
    await ready(s)
    expect(s.setMode('plan')).toBe(true)
    expect(s.mode).toBe('auto') // not before the confirmation
    await until(() => s.mode === 'plan')
    expect(wire.some(w => w.t === 'info' && w.info.mode === 'plan')).toBe(true)
  })

  it('E01-REQ-12: a CLI error keeps the old mode and leaves a plain note', async () => {
    process.env.FAKE_CLAUDE_REFUSE_MODE = 'plan'
    const { s, wire } = make()
    await ready(s)
    s.setMode('plan')
    await until(() => wire.some(w => w.t === 'note'))
    expect(s.mode).toBe('auto')
    expect((wire.find(w => w.t === 'note') as any).text).toMatch(/^Claude kept its mode: /)
  })

  it('never offers bypassPermissions or dontAsk', async () => {
    const { s } = make()
    await ready(s)
    expect(s.setMode('bypassPermissions')).toBe(false)
    expect(s.setMode('dontAsk')).toBe(false)
    expect(s.setMode(42)).toBe(false)
  })

  it('E01-REQ-13: picking haiku applies it, and the next turn reports that model', async () => {
    const { s } = make()
    await ready(s)
    expect(s.setModel('haiku')).toBe(true)
    await until(() => s.model === 'haiku')
    expect(s.activeModel).toBe('claude-haiku-5-5')
    s.prompt('say ok')
    await until(() => !s.busy)
    expect(s.info().activeModel).toBe('claude-haiku-5-5')
  })

  it('E01-REQ-13: an error keeps the old model, plus a note; unknown values are refused', async () => {
    const { s, wire } = make()
    await ready(s)
    expect(s.setModel('not-in-the-list')).toBe(false)
    s.setModel('broken')
    await until(() => wire.some(w => w.t === 'note'))
    expect(s.model).toBeNull()
    expect((wire.find(w => w.t === 'note') as any).text).toMatch(/^Claude kept its model: Model 'broken' not found/)
  })

  it('E01-REQ-14: Stop interrupts; late deltas, then a quiet stopped line; a new prompt works', async () => {
    const { s } = make()
    await ready(s)
    s.prompt('a long one please')
    await until(() => s.items.some(i => i.k === 'agent' && i.text.length > 20))
    expect(s.interrupt()).toBe(true)
    await until(() => !s.busy)
    expect(s.items.map(i => i.k)).toEqual(['user', 'agent', 'stopped'])
    expect((s.items[1] as any).text).toMatch(/late deltas$/)
    expect(s.interrupt()).toBe(false) // idle
    s.prompt('say ok')
    await until(() => !s.busy)
    expect(s.items.at(-1)).toMatchObject({ k: 'agent', text: 'ok' })
  })

  it('Stop while a card waits: the CLI cancels the request and the card goes', async () => {
    const { s, cwd } = make()
    await ready(s)
    s.prompt('waitstop')
    await until(() => s.cards.length === 1)
    s.interrupt()
    await until(() => !s.busy)
    expect(s.cards).toHaveLength(0)
    expect(s.items.at(-1)!.k).toBe('stopped')
    expect(existsSync(join(cwd, 'never.txt'))).toBe(false)
  })

  it('E01-REQ-08, INV-2: allow all on: Write is allowed without a card, with a step line', async () => {
    const { s, cwd, wire } = make()
    await ready(s)
    s.setAllowAll(true)
    expect(wire.some(w => w.t === 'info' && w.info.allowAll)).toBe(true)
    s.prompt('write hello.txt')
    await until(() => !s.busy)
    expect(wire.some(w => w.t === 'card')).toBe(false)
    expect(readFileSync(join(cwd, 'hello.txt'), 'utf8')).toBe('hi')
    expect(s.items.some(i => i.k === 'step' && i.text === 'allowed: Write hello.txt')).toBe(true)
    expect(s.info().allowAll).toBe(true) // stays on until turned off or the session ends
  })

  it('INV-2: a question while allow all is on is still a question card', async () => {
    const { s } = make()
    await ready(s)
    s.setAllowAll(true)
    s.prompt('ask me a question')
    await until(() => s.cards.length === 1)
    expect(s.cards[0].kind).toBe('question')
    s.answerQuestion(s.cards[0].id, { 'Which colour?': 'Red' })
    await until(() => !s.busy)
  })

  it('INV-2: a plan approval (ExitPlanMode) while allow all is on is still a card', async () => {
    const { s, wire } = make()
    await ready(s)
    s.setAllowAll(true)
    s.prompt('plan something')
    await until(() => s.cards.length === 1)
    expect(s.cards[0]).toMatchObject({ kind: 'permission', tool: 'ExitPlanMode', plan: '1. Add a header\n2. Make it sticky' })
    expect(s.items.some(i => i.k === 'step' && i.text.startsWith('allowed:'))).toBe(false)
    s.answerPermission(s.cards[0].id, true)
    await until(() => !s.busy)
    expect(wire.some(w => w.t === 'card')).toBe(true)
  })

  it('INV-1, INV-2: allow all is off at start and after Start again; requests show cards', async () => {
    const { s, cwd } = make()
    await ready(s)
    s.setAllowAll(true)
    s.stop()
    await until(() => s.ended)
    const again = new ClaudeSession({ cwd, bin: FAKE, transcript: s.items })
    live.push(again)
    again.start()
    expect(again.allowAll).toBe(false)
    again.prompt('write hello.txt')
    await until(() => again.cards.length === 1)
    expect(existsSync(join(cwd, 'hello.txt'))).toBe(false)
  })

  it('E01-REQ-10: attachments go after the prompt text as <file> blocks; the item shows only names', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'omnod-user-')), 'user.json')
    process.env.FAKE_CLAUDE_USER_OUT = out
    const { s, wire } = make()
    await ready(s)
    s.prompt('what is in this file?', [{ path: 'src/app.vue', text: '<template>hi</template>' }])
    await until(() => existsSync(out))
    expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual([
      { type: 'text', text: 'what is in this file?' },
      { type: 'text', text: '<file path="src/app.vue">\n<template>hi</template>\n</file>' },
    ])
    const item = (wire.find(w => w.t === 'item' && w.item.k === 'user') as any).item
    expect(item).toEqual({ k: 'user', id: item.id, text: 'what is in this file?', files: ['src/app.vue'] })
    await until(() => !s.busy)
  })

  it('E01-REQ-15: a slash command, known or not, is sent unchanged as the prompt text', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'omnod-user-')), 'user.json')
    process.env.FAKE_CLAUDE_USER_OUT = out
    const { s } = make()
    await ready(s)
    // The fake rewrites the file per prompt; a read can land mid-write, so a parse failure just means "not yet".
    const sent = () => { try { return JSON.parse(readFileSync(out, 'utf8')) } catch { return undefined } }
    s.prompt('/review 12')
    await until(() => existsSync(out) && sent() !== undefined)
    expect(sent()).toBe('/review 12')
    await until(() => !s.busy)
    s.prompt('/nosuchcommand x')
    await until(() => sent() === '/nosuchcommand x')
  })
})
