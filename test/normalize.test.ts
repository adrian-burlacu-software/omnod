import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { normalize, parseLine, stepText, type UiEvent } from '../server/utils/normalize'

const lines = readFileSync(new URL('./fixtures/spike-events.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean)
const events: UiEvent[] = lines.flatMap(l => normalize(parseLine(l)))

describe('normalize against the spike log', () => {
  it('streams text deltas separately from whole messages', () => {
    const deltas = events.filter(e => e.type === 'delta')
    expect(deltas.length).toBeGreaterThan(10)
    expect(events.filter(e => e.type === 'text_start').length).toBe(4)
    const texts = events.filter(e => e.type === 'text') as Extract<UiEvent, { type: 'text' }>[]
    expect(texts[0].text).toBe('I created `hello.txt` containing `hi` in the project directory.')
  })

  it('turns tool_use into a step with its detail', () => {
    const tools = events.filter(e => e.type === 'tool') as Extract<UiEvent, { type: 'tool' }>[]
    expect(tools.map(t => t.step)).toEqual(['▸ Write hello.txt', '▸ Write denied.txt'])
  })

  it('turns can_use_tool into permission requests', () => {
    const perms = events.filter(e => e.type === 'permission') as Extract<UiEvent, { type: 'permission' }>[]
    expect(perms).toHaveLength(2)
    expect(perms[0]).toMatchObject({ tool: 'Write', summary: 'hello.txt', requestId: '908a25e7-9af2-40a2-a4b0-c5038458e745' })
    expect(perms[0].input).toMatchObject({ content: 'hi' })
  })

  it('maps results: ok, ok, stopped, ok', () => {
    const results = events.filter(e => e.type === 'result').map(e => (e as any).outcome)
    expect(results).toEqual(['ok', 'ok', 'stopped', 'ok'])
  })

  it('shows the stopped line after the late deltas', () => {
    const stopAt = events.findIndex(e => e.type === 'result' && e.outcome === 'stopped')
    const lastDeltaBefore = events.slice(0, stopAt).map(e => e.type).lastIndexOf('delta')
    expect(lastDeltaBefore).toBeGreaterThan(0)
    expect(lastDeltaBefore).toBeLessThan(stopAt)
  })
})

describe('normalize edge cases', () => {
  it('skips malformed lines', () => {
    expect(parseLine('not json')).toBeNull()
    expect(parseLine('{"type": broken')).toBeNull()
    expect(parseLine('')).toBeNull()
    expect(normalize(null)).toEqual([])
    expect(normalize({ type: 'mystery' })).toEqual([])
  })

  it('ignores subagent output', () => {
    expect(normalize({ type: 'stream_event', parent_tool_use_id: 'toolu_x', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'x' } } })).toEqual([])
  })

  it('reads AskUserQuestion as a question', () => {
    const [q] = normalize({ type: 'control_request', request_id: 'r1', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions: [{ question: 'Which?', header: 'Pick', multiSelect: false, options: [{ label: 'A', description: 'first' }, { label: 'B' }] }] } } })
    expect(q).toMatchObject({ type: 'question', requestId: 'r1', questions: [{ question: 'Which?', options: [{ label: 'A', description: 'first' }, { label: 'B' }] }] })
  })

  it('answers other control requests as unsupported', () => {
    expect(normalize({ type: 'control_request', request_id: 'h1', request: { subtype: 'hook_callback' } })).toEqual([{ type: 'unsupported_request', requestId: 'h1' }])
  })

  it('spots the CLI not-logged-in wording', () => {
    const ev = normalize({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' })
    expect(ev[0]).toEqual({ type: 'signed_out' })
    expect(normalize({ type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text: 'Invalid API key · Please run /login' }] } })[0]).toEqual({ type: 'signed_out' })
  })

  it('does not take a real reply mentioning /login as signed out', () => {
    const ev = normalize({ type: 'assistant', message: { model: 'claude-x', content: [{ type: 'text', text: 'I added a /login route. Please run /login to test.' }] } })
    expect(ev.some(e => e.type === 'signed_out')).toBe(false)
  })

  it('reports other result errors', () => {
    expect(normalize({ type: 'result', subtype: 'error_max_turns', is_error: true })).toEqual([{ type: 'result', outcome: 'error', message: 'error_max_turns' }])
  })

  it('writes plain step lines', () => {
    expect(stepText('Bash', { command: 'ls\necho hi' })).toBe('▸ Bash ls')
    expect(stepText('Edit', { file_path: '/a/b/header.css' })).toBe('▸ Edit header.css')
    expect(stepText('TodoWrite', {})).toBe('▸ TodoWrite')
  })
})
