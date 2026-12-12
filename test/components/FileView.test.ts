// Landing on a search hit (story 3.2, E03-REQ-05) in a fake DOM: the line decoration and the file
// view's `line` prop. Fix by hand (story 3.3): editing, Save, the conflict screen, and the drafts.
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import FileTabs from '~/components/FileTabs.vue'
import FileView from '~/components/FileView.vue'
import SaveConflict from '~/components/SaveConflict.vue'
import type { Draft } from '~/composables/useOmnod'
import { useCodeView } from '~/composables/useCodeView'
import { markedLine, markLine, textEdits, ZEBRA_RULE } from '~/utils/editor'

// The code view's switches are shared and stored: every test starts from the defaults.
function resetCodeView() {
  const code = useCodeView()
  code.setWrap(true)
  code.setNumbers(false)
  localStorage.clear()
}
beforeEach(resetCodeView)
afterEach(resetCodeView)

/** The line numbers the mark sits on. */
function marked(state: EditorState): number[] {
  const out: number[] = []
  const deco = state.field(markedLine).deco
  deco.between(0, state.doc.length, (from) => { out.push(state.doc.lineAt(from).number) })
  return out
}
const text = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join('\n')

describe('markLine (editor.ts)', () => {
  it('marks line N, and a resend of the text keeps the mark on line N', () => {
    let s = EditorState.create({ doc: text, extensions: [markedLine] })
    s = s.update({ effects: markLine(s, 7) }).state
    expect(marked(s)).toEqual([7])
    expect(s.field(markedLine).line).toBe(7)
    // Lines added above: the mark stays on line number 7, not on the old line's text.
    const next = 'new a\nnew b\n' + text
    s = s.update({ changes: textEdits(s.doc.toString(), next)! }).state
    expect(marked(s)).toEqual([7])
    expect(s.doc.line(7).text).toBe('line 5')
  })

  it('scrolls only to a line the text has, and clears with no line', () => {
    let s = EditorState.create({ doc: 'a\nb', extensions: [markedLine] })
    expect(markLine(s, 2)).toHaveLength(2)
    expect(markLine(s, 9)).toHaveLength(1)
    s = s.update({ effects: markLine(s, 9) }).state
    expect(marked(s)).toEqual([])
    s = s.update({ effects: markLine(s, 2) }).state
    s = s.update({ effects: markLine(s, undefined) }).state
    expect(marked(s)).toEqual([])
  })
})

describe('FileView line', () => {
  it('marks the line once the text arrives, and keeps it through a resend', async () => {
    const w = mount(FileView, { props: { path: 'a.ts', file: null, files: ['a.ts'], line: 12 }, attachTo: document.body, global: { components: { FileTabs } } })
    expect(w.find('.cm-hit-line').exists()).toBe(false)
    await w.setProps({ file: { path: 'a.ts', text } })
    await new Promise(r => setTimeout(r, 20))
    const view = EditorView.findFromDOM(w.find('.cm-editor').element as HTMLElement)!
    expect(view.state.field(markedLine).line).toBe(12)
    expect(w.find('.cm-hit-line').text()).toBe('line 12')
    await w.setProps({ file: { path: 'a.ts', text: 'top\n' + text } })
    await new Promise(r => setTimeout(r, 20))
    expect(view.state.field(markedLine).line).toBe(12)
    expect(w.find('.cm-hit-line').text()).toBe('line 11')
    w.unmount()
  })
})

describe('FileView code options (Settings: wrap, line numbers; shaded lines)', () => {
  it('defaults: wrapped, no numbers, shaded; flipping a switch reconfigures the same editor', async () => {
    const code = useCodeView()
    expect(code.state).toEqual({ wrap: true, numbers: false })
    const w = mount(FileView, { props: { path: 'a.txt', file: { path: 'a.txt', text }, files: ['a.txt'] }, attachTo: document.body, global: { components: { FileTabs } } })
    await new Promise(r => setTimeout(r, 20))
    const view = EditorView.findFromDOM(w.find('.cm-editor').element as HTMLElement)!
    expect(w.find('.cm-lineNumbers').exists()).toBe(false)
    expect(w.find('.cm-content').classes()).toContain('cm-lineWrapping')
    // Every second line shaded: line 2 is, line 1 is not.
    const lines = w.findAll('.cm-line')
    expect(lines[0]!.classes()).not.toContain('cm-zebra')
    expect(lines[1]!.classes()).toContain('cm-zebra')

    code.setNumbers(true)
    await nextTick()
    expect(w.find('.cm-lineNumbers').exists()).toBe(true)
    code.setWrap(false)
    await nextTick()
    expect(w.find('.cm-content').classes()).not.toContain('cm-lineWrapping')
    expect(localStorage.getItem('omnod.codeView')).toBe(JSON.stringify({ wrap: false, numbers: true }))
    // The same editor, not a new one: the reader's place stays.
    expect(EditorView.findFromDOM(w.find('.cm-editor').element as HTMLElement)).toBe(view)
    expect(w.findAll('.cm-line')[1]!.classes()).toContain('cm-zebra')

    code.setNumbers(false)
    code.setWrap(true)
    await nextTick()
    expect(w.find('.cm-lineNumbers').exists()).toBe(false)
    expect(w.find('.cm-content').classes()).toContain('cm-lineWrapping')
    expect(EditorView.findFromDOM(w.find('.cm-editor').element as HTMLElement)).toBe(view)
    w.unmount()
  })

  it('the hit line keeps its mark over the shade', async () => {
    // Line 12 is even, so it carries the shade class as well as the mark; the shade rule skips it.
    const w = mount(FileView, { props: { path: 'a.txt', file: { path: 'a.txt', text }, files: ['a.txt'], line: 12 }, attachTo: document.body, global: { components: { FileTabs } } })
    await new Promise(r => setTimeout(r, 20))
    const hit = w.get('.cm-hit-line')
    expect(hit.text()).toBe('line 12')
    expect(hit.classes()).toContain('cm-zebra')
    expect(ZEBRA_RULE).toContain(':not(.cm-hit-line)')
    w.unmount()
  })
})

// Fix by hand (story 3.3): ✎, typing, Save, the changed-on-disk notice and the conflict screen.
describe('FileView editing (story 3.3)', () => {
  const draft = (o: Partial<Draft> = {}): Draft => ({ path: 'a.txt', base: 'h1', eol: 'lf', original: 'one\ntwo\n', text: 'one\ntwo\n', editing: true, saving: false, diskChanged: false, conflict: null, ...o })
  const mountView = (props: Record<string, unknown>) => mount(FileView, { props: { path: 'a.txt', files: ['a.txt'], file: { path: 'a.txt', text: 'one\ntwo\n', hash: 'h1', eol: 'lf' }, ...props }, attachTo: document.body, global: { components: { FileTabs, SaveConflict } } })
  const editorOf = (w: ReturnType<typeof mountView>) => EditorView.findFromDOM(w.find('.cm-editor').element as HTMLElement)!

  it('opens read-only with ✎; a file without a hash (binary, not UTF-8) has none', async () => {
    const w = mountView({})
    await new Promise(r => setTimeout(r, 20))
    expect(editorOf(w).state.readOnly).toBe(true)
    expect(w.find('[aria-label="Save"]').exists()).toBe(false)
    await w.get('[aria-label="Edit"]').trigger('click')
    expect(w.emitted('edit')).toEqual([['a.txt']])
    await w.setProps({ file: { path: 'a.txt', text: 'x\n' } })
    expect(w.find('[aria-label="Edit"]').exists()).toBe(false)
    w.unmount()
  })

  it('editing: typing reaches the draft, Save is offered once something changed, ✕ stops editing', async () => {
    const w = mountView({ draft: draft() })
    await new Promise(r => setTimeout(r, 20))
    const view = editorOf(w)
    expect(view.state.readOnly).toBe(false)
    expect(w.get('[aria-label="Save"]').attributes('disabled')).toBeDefined()
    view.dispatch({ changes: { from: 0, to: 3, insert: 'ONE' }, userEvent: 'input' })
    expect(w.emitted('text')).toEqual([['a.txt', 'ONE\ntwo\n']])
    await w.setProps({ draft: draft({ text: 'ONE\ntwo\n' }) })
    await w.get('[aria-label="Save"]').trigger('click')
    expect(w.emitted('save')).toEqual([['a.txt']])
    await w.get('[aria-label="Stop editing"]').trigger('click')
    expect(w.emitted('stopEdit')).toEqual([['a.txt']])
    // Stopped with unsaved edits: read-only, the draft still shown, and Discard offered.
    await w.setProps({ draft: draft({ text: 'ONE\ntwo\n', editing: false }) })
    await nextTick()
    expect(view.state.readOnly).toBe(true)
    expect(view.state.doc.toString()).toBe('ONE\ntwo\n')
    expect(w.text()).toContain('Unsaved edits')
    await w.get('.file-unsaved button').trigger('click')
    expect(w.emitted('discard')).toEqual([['a.txt']])
    w.unmount()
  })

  it('a change on disk is not poured into the draft; a notice says Save will show both', async () => {
    const w = mountView({ draft: draft({ text: 'mine\n' }) })
    await new Promise(r => setTimeout(r, 20))
    await w.setProps({ file: { path: 'a.txt', text: 'agent\n', hash: 'h2', eol: 'lf' }, draft: draft({ text: 'mine\n', diskChanged: true }) })
    await new Promise(r => setTimeout(r, 20))
    expect(editorOf(w).state.doc.toString()).toBe('mine\n')
    expect(w.text()).toContain('The file changed on disk. Save will show both versions.')
    // The draft discarded: the disk's text comes in.
    await w.setProps({ draft: null })
    await new Promise(r => setTimeout(r, 20))
    expect(editorOf(w).state.doc.toString()).toBe('agent\n')
    w.unmount()
  })

  it('a refused save: both versions as a diff, and the three choices', async () => {
    const w = mountView({ draft: draft({ text: 'one\nmine\n', conflict: { text: 'one\nagent\n', hash: 'h2' } }) })
    await new Promise(r => setTimeout(r, 20))
    const c = w.get('.save-conflict')
    expect(c.text()).toContain('The file changed since you started.')
    expect(c.find('.cm-changedLine').text()).toBe('mine')
    expect(c.find('.cm-deletedLine').text()).toBe('agent')
    expect(w.find('[aria-label="Save"]').exists()).toBe(false)
    const btn = (t: string) => c.findAll('button').find(b => b.text() === t)!
    await btn('Keep mine').trigger('click')
    await btn("Take Claude's").trigger('click')
    await btn('Back to editing').trigger('click')
    expect(w.emitted('keepMine')).toEqual([['a.txt']])
    expect(w.emitted('takeTheirs')).toEqual([['a.txt']])
    expect(w.emitted('backToEditing')).toEqual([['a.txt']])
    w.unmount()
  })

  it('a mixed-ending file is read-only and says so in place of ✎', () => {
    const w = mountView({ file: { path: 'a.txt', text: 'a\r\nb\n', readonly: 'Mixed line endings: read-only here' } })
    expect(w.find('[aria-label="Edit"]').exists()).toBe(false)
    expect(w.get('.file-head').text()).toContain('Mixed line endings: read-only here')
    w.unmount()
  })

  it('after a save (the draft goes) the view is read-only again with ✎, and undo stays', async () => {
    const w = mountView({ draft: draft() })
    await new Promise(r => setTimeout(r, 20))
    const view = editorOf(w)
    view.dispatch({ changes: { from: 0, to: 3, insert: 'ONE' }, userEvent: 'input' })
    await w.setProps({ draft: null, file: { path: 'a.txt', text: 'ONE\ntwo\n', hash: 'h2', eol: 'lf' } })
    await new Promise(r => setTimeout(r, 20))
    expect(view.state.readOnly).toBe(true)
    expect(w.find('[aria-label="Save"]').exists()).toBe(false)
    expect(w.find('[aria-label="Edit"]').exists()).toBe(true)
    expect(view.state.doc.toString()).toBe('ONE\ntwo\n')
    // Editing again: the history kept, so undo takes the typed change back.
    await w.setProps({ draft: draft({ base: 'h2', original: 'ONE\ntwo\n', text: 'ONE\ntwo\n' }) })
    await nextTick()
    expect(view.state.readOnly).toBe(false)
    const { undo } = await import('@codemirror/commands')
    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('one\ntwo\n')
    w.unmount()
  })

  it('marks a tab with unsaved edits', () => {
    const w = mount(FileTabs, { props: { files: ['a.txt', 'b.txt'], current: 'a.txt', dirty: ['b.txt'] } })
    expect(w.findAll('.ftab')[1]!.classes()).toContain('unsaved')
    expect(w.findAll('[role="tab"]')[1]!.attributes('aria-label')).toBe('b.txt, unsaved edits')
    expect(w.findAll('[role="tab"]')[0]!.attributes('aria-label')).toBe('a.txt')
  })
})

/** A WebSocket stand-in: the test reads what was sent and answers as the server would. */
class FakeSocket {
  static OPEN = 1
  static last: FakeSocket | null = null
  readyState = 1
  sent: any[] = []
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor() { FakeSocket.last = this; setTimeout(() => this.onopen?.(), 0) }
  send(s: string) { this.sent.push(JSON.parse(s)) }
  close() {}
  recv(m: unknown) { this.onmessage?.({ data: JSON.stringify(m) }) }
}

describe('drafts in useOmnod (story 3.3)', () => {
  it('save, a refused save, Back to editing and Keep mine; unload asks while edits are unsaved', async () => {
    vi.stubGlobal('WebSocket', FakeSocket)
    const { useOmnod } = await import('~/composables/useOmnod')
    const o = useOmnod()
    await new Promise(r => setTimeout(r, 5))
    const ws = FakeSocket.last!
    ws.recv({ t: 'hello', agent: 'ready', project: { name: 'p', path: '/p' }, items: [], cards: [] })
    o.showFile('a.txt')
    ws.recv({ t: 'read', path: 'a.txt', text: 'one\r\ntwo\r\n', hash: 'h1', eol: 'crlf' })
    expect(o.startEdit('a.txt')).toBe(true)
    const d = () => o.state.drafts['a.txt']!
    expect(d()).toMatchObject({ base: 'h1', eol: 'crlf', text: 'one\ntwo\n', editing: true })
    o.setDraftText('a.txt', 'ONE\ntwo\n')
    // Unsaved: leaving the page asks.
    const ev = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)

    // The agent writes meanwhile: the draft is told, not changed.
    ws.recv({ t: 'read', path: 'a.txt', text: 'agent\r\n', hash: 'h2', eol: 'crlf' })
    expect(d()).toMatchObject({ text: 'ONE\ntwo\n', diskChanged: true })
    let p = o.save('a.txt')
    const req = ws.sent.at(-1)
    expect(req).toMatchObject({ t: 'save', path: 'a.txt', base: 'h1', text: 'ONE\ntwo\n', eol: 'crlf' })
    ws.recv({ t: 'save', rid: req.rid, ok: false, conflict: { text: 'agent\r\n', hash: 'h2' } })
    await p
    expect(d().conflict).toEqual({ text: 'agent\r\n', hash: 'h2' })
    expect(d().text).toBe('ONE\ntwo\n')

    // Back to editing: the next Save is checked against the version shown.
    o.backToEditing('a.txt')
    expect(d()).toMatchObject({ base: 'h2', original: 'agent\n', conflict: null, editing: true })
    p = o.save('a.txt')
    const req2 = ws.sent.at(-1)
    expect(req2.base).toBe('h2')
    ws.recv({ t: 'save', rid: req2.rid, ok: false, conflict: { text: 'again\n', hash: 'h3' } })
    await p
    // Keep mine: checked against that version.
    p = o.keepMine('a.txt')
    const req3 = ws.sent.at(-1)
    expect(req3).toMatchObject({ t: 'save', base: 'h3', text: 'ONE\ntwo\n' })
    expect(req3.keep).toBe(true)
    ws.recv({ t: 'save', rid: req3.rid, ok: true, hash: 'h4' })
    await p
    // Saved: edit mode ends by itself; the view shows the saved text, its hash the next base.
    expect(o.state.drafts['a.txt']).toBeUndefined()
    expect(o.state.file).toMatchObject({ text: 'ONE\ntwo\n', hash: 'h4' })
    const ev2 = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(ev2)
    expect(ev2.defaultPrevented).toBe(false)
    // Stopping an unchanged draft drops it; Take Claude's drops a changed one.
    o.startEdit('a.txt')
    expect(o.state.drafts['a.txt']!.base).toBe('h4')
    o.stopEdit('a.txt')
    expect(o.state.drafts['a.txt']).toBeUndefined()
    o.startEdit('a.txt')
    o.setDraftText('a.txt', 'x')
    o.takeTheirs('a.txt')
    expect(o.state.drafts['a.txt']).toBeUndefined()

    // An unshowable disk version (binary, too large): Back to editing, and the next Save keeps mine.
    o.startEdit('a.txt')
    o.setDraftText('a.txt', 'y\n')
    p = o.save('a.txt')
    const req4 = ws.sent.at(-1)
    ws.recv({ t: 'save', rid: req4.rid, ok: false, conflict: { text: null, hash: 'big' } })
    await p
    o.backToEditing('a.txt')
    expect(d()).toMatchObject({ base: 'big', keep: true, editing: true })
    p = o.save('a.txt')
    expect(ws.sent.at(-1)).toMatchObject({ base: 'big', keep: true })
    ws.recv({ t: 'save', rid: ws.sent.at(-1).rid, ok: false, message: 'x' })
    await p

    // Another project: unsaved drafts are kept under theirs and come back with their tabs.
    expect(o.dirtyCount()).toBe(1)
    ws.recv({ t: 'hello', agent: 'ready', project: { name: 'q', path: '/q' }, items: [], cards: [] })
    expect(o.state.drafts).toEqual({})
    expect(o.dirtyCount()).toBe(0)
    const ev3 = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(ev3)
    expect(ev3.defaultPrevented).toBe(true)
    ws.recv({ t: 'hello', agent: 'ready', project: { name: 'p', path: '/p' }, items: [], cards: [] })
    expect(o.state.drafts['a.txt']).toMatchObject({ text: 'y\n', editing: false })
    expect(o.state.openFiles).toContain('a.txt')
    vi.unstubAllGlobals()
  })
})
