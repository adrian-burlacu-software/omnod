// Landing on a search hit (story 3.2, E03-REQ-05) in a fake DOM: the line decoration and the file
// view's `line` prop.
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import FileTabs from '~/components/FileTabs.vue'
import FileView from '~/components/FileView.vue'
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
