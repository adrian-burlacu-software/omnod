// The phone's state (useOmnod) against a fake socket: a save's reply and the draft it settles.
import { beforeAll, describe, expect, it } from 'vitest'
import { isDirty, useOmnod } from '~/composables/useOmnod'

class FakeSocket {
  static OPEN = 1
  static last: FakeSocket | null = null
  readyState = 1
  sent: any[] = []
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor() { FakeSocket.last = this }
  send(data: string) { this.sent.push(JSON.parse(data)) }
  close() { /* stays open for the tests */ }
  /** A message from the server. */
  get(msg: Record<string, unknown>) { this.onmessage?.({ data: JSON.stringify(msg) }) }
}

let omnod: ReturnType<typeof useOmnod>
let sock: FakeSocket

beforeAll(() => {
  ;(globalThis as any).WebSocket = FakeSocket
  omnod = useOmnod()
  sock = FakeSocket.last!
  sock.onopen?.()
  sock.get({ t: 'hello', agent: 'ready', project: { name: 'p', path: '/p' }, items: [], cards: [], busy: false, ended: false, info: null, sessions: [], sessionId: null, changes: null })
})

/** Opens `path` with `text` on disk and starts editing it. */
function edit(path: string, text: string, hash: string) {
  omnod.showFile(path)
  sock.get({ t: 'read', path, text, hash, eol: 'lf' })
  expect(omnod.startEdit(path)).toBe(true)
}
const saveSent = () => sock.sent.filter(m => m.t === 'save').at(-1)

describe('saving a hand edit (story 3.3)', () => {
  it('drops the draft once its text is saved', async () => {
    edit('a.ts', 'one\n', 'h1')
    omnod.setDraftText('a.ts', 'two\n')
    const saved = omnod.save('a.ts')
    expect(saveSent()).toMatchObject({ path: 'a.ts', base: 'h1', text: 'two\n' })
    sock.get({ t: 'save', rid: saveSent().rid, path: 'a.ts', ok: true, hash: 'h2' })
    expect((await saved).ok).toBe(true)
    expect(omnod.state.drafts['a.ts']).toBeUndefined()
    expect(omnod.state.file).toMatchObject({ path: 'a.ts', text: 'two\n', hash: 'h2' })
  })

  it('keeps what was typed while the save was on its way, as a draft over the saved text', async () => {
    edit('b.ts', 'one\n', 'h1')
    omnod.setDraftText('b.ts', 'two\n')
    const saved = omnod.save('b.ts')
    // Typed on before the reply came.
    omnod.setDraftText('b.ts', 'two\nthree\n')
    sock.get({ t: 'save', rid: saveSent().rid, path: 'b.ts', ok: true, hash: 'h2' })
    expect((await saved).ok).toBe(true)
    const d = omnod.state.drafts['b.ts']
    expect(d).toMatchObject({ text: 'two\nthree\n', base: 'h2', original: 'two\n', editing: true, saving: false, diskChanged: false })
    expect(isDirty(d)).toBe(true)
    // The next save is checked against the bytes just saved.
    void omnod.save('b.ts')
    expect(saveSent()).toMatchObject({ path: 'b.ts', base: 'h2', text: 'two\nthree\n' })
  })
})

describe('tool step details (step_out)', () => {
  it('attaches the output to its step; the no-output form only stops it running', () => {
    sock.get({ t: 'item', item: { k: 'step', id: 9001, text: '▸ Bash ls', tool: { name: 'Bash', input: 'ls', running: true } } })
    sock.get({ t: 'item', item: { k: 'step', id: 9002, text: '▸ Bash x', tool: { name: 'Bash', input: 'x', running: true } } })
    const step = (id: number) => omnod.state.items.find(i => i.id === id) as Extract<(typeof omnod.state.items)[number], { k: 'step' }>
    sock.get({ t: 'step_out', id: 9001, output: 'a.ts', error: true, cut: true })
    expect(step(9001).tool).toEqual({ name: 'Bash', input: 'ls', output: 'a.ts', error: true, cut: true })
    sock.get({ t: 'step_out', id: 9002 })
    expect(step(9002).tool).toEqual({ name: 'Bash', input: 'x' })
  })
})
