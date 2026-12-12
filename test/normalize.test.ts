import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { capToolText, normalize, parseLine, stepText, toolInput, type UiEvent } from '../server/utils/normalize'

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

  it('keeps each call\'s input and turns the echoed tool_result into its output', () => {
    const tools = events.filter(e => e.type === 'tool') as Extract<UiEvent, { type: 'tool' }>[]
    expect(tools[0]!.input).toBe('/home/user/project/hello.txt\n\nhi')
    const results = events.filter(e => e.type === 'tool_result') as Extract<UiEvent, { type: 'tool_result' }>[]
    expect(results).toHaveLength(2)
    expect(results[0]).toMatchObject({ id: tools[0]!.id, isError: false, cut: false })
    expect(results[0]!.text).toMatch(/^File created successfully/)
    expect(results[1]).toEqual({ type: 'tool_result', id: tools[1]!.id, text: 'The user said no to this.', isError: true, cut: false })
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

// The user, 2026-12-12: tapping a tool step shows the whole call and its output.
describe('tool step details', () => {
  const use = (name: string, input: unknown) => normalize({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_1', name, input }] } })[0] as Extract<UiEvent, { type: 'tool' }>
  const result = (content: unknown, isError?: boolean) =>
    normalize({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content, ...(isError ? { is_error: true } : {}) }] } })

  it('T1: a multi-line Bash command is kept whole; the step line stays its first line', () => {
    const command = 'set -e\ncd src\nls -la\necho done\nexit 0'
    const ev = use('Bash', { command, description: 'List' })
    expect(ev).toEqual({ type: 'tool', id: 'toolu_1', name: 'Bash', step: '▸ Bash set -e', input: command })
  })

  it('T6: Edit shows the path, then the old and the new text; other tools key: value lines', () => {
    expect(use('Edit', { file_path: '/p/a.ts', old_string: 'a\nb', new_string: 'c' }).input).toBe('/p/a.ts\n\nold:\na\nb\n\nnew:\nc')
    expect(use('Edit', { file_path: '/p/a.ts', old_string: 'a', new_string: 'b', replace_all: true }).input).toBe('/p/a.ts\n\nold:\na\n\nnew:\nb\n\nreplace_all: true')
    expect(use('Grep', { pattern: 'foo', path: 'src', '-n': true, glob: '*.ts' }).input).toBe('pattern: foo\npath: src\n-n: true\nglob: *.ts')
    expect(use('Task', { description: 'Look', prompt: 'line 1\nline 2' }).input).toBe('description: Look\nprompt:\n  line 1\n  line 2')
  })

  it('shows lists and nested fields as indented lines, never raw JSON (TodoWrite)', () => {
    const input = use('TodoWrite', { todos: [
      { content: 'Fix the "header"', status: 'completed', activeForm: 'Fixing' },
      { content: 'Add tests', status: 'pending', activeForm: 'Adding' },
    ] }).input
    expect(input).toBe([
      'todos:',
      '  - content: Fix the "header"',
      '    status: completed',
      '    activeForm: Fixing',
      '  - content: Add tests',
      '    status: pending',
      '    activeForm: Adding',
    ].join('\n'))
    expect(use('X', { opts: { deep: { on: true }, tags: ['a', 'b'], none: [] }, n: 3 }).input)
      .toBe('opts:\n  deep:\n    on: true\n  tags:\n    - a\n    - b\n  none: []\nn: 3')
  })

  it('reads the result: text blocks joined, images as [image], a string as is', () => {
    expect(result([{ type: 'text', text: 'one' }, { type: 'image', source: {} }, { type: 'text', text: 'two' }])).toEqual([{ type: 'tool_result', id: 'toolu_1', text: 'one\n[image]\ntwo', isError: false, cut: false }])
    expect(result('plain')).toMatchObject([{ text: 'plain' }])
    // Omnod's own prompts (text content) and blocks without an id give nothing.
    expect(normalize({ type: 'user', message: { role: 'user', content: 'hi' } })).toEqual([])
    expect(normalize({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'x' }] } })).toEqual([])
  })

  it('T3: an error result is marked', () => {
    expect(result('Exit code 1', true)).toMatchObject([{ text: 'Exit code 1', isError: true }])
  })

  it('T2: huge output is cut at 200 lines, and at 20 KB', () => {
    const big = Array.from({ length: 10_000 }, (_, i) => `line ${i}`).join('\n')
    const [r] = result(big) as Extract<UiEvent, { type: 'tool_result' }>[]
    expect(r!.cut).toBe(true)
    expect(r!.text.split('\n')).toHaveLength(200)
    expect(r!.text.endsWith('line 199')).toBe(true)
    const wide = 'x'.repeat(50_000)
    expect(capToolText(wide)).toEqual({ text: 'x'.repeat(20_000), cut: true })
    // 20 KB in UTF-8 bytes, cut at a code point: no half of a surrogate pair or a multi-byte character.
    const emoji = capToolText('😀'.repeat(6_000))
    expect(emoji).toEqual({ text: '😀'.repeat(5_000), cut: true })
    const odd = capToolText('a' + 'é'.repeat(10_000))
    expect(odd.cut).toBe(true)
    expect(Buffer.byteLength(odd.text)).toBe(19_999)
    expect(odd.text.endsWith('é')).toBe(true)
    // Exactly at the cap, or with a final newline, nothing is cut.
    const lines200 = Array.from({ length: 200 }, () => 'y').join('\n')
    expect(capToolText(lines200)).toEqual({ text: lines200, cut: false })
    expect(capToolText(lines200 + '\n')).toEqual({ text: lines200 + '\n', cut: false })
    // A huge input is capped too, and says so.
    const input = toolInput('Bash', { command: big })
    expect(input.split('\n')).toHaveLength(201)
    expect(input.endsWith('\n…')).toBe(true)
  })
})
