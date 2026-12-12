// A change card's then-diff (story 2.4) in a fake DOM: history, so no nod bar; "Current diff" only
// while the file has a live change. The live diff keeps its nod bar.
import { mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditorView } from '@codemirror/view'
import { useCodeView } from '~/composables/useCodeView'
import { ZEBRA_RULE } from '~/utils/editor'
import type { ChangedFile, Diff } from '~/composables/useOmnod'
import NodBar from '~/components/NodBar.vue'
import ChangeCounts from '~/components/ChangeCounts.vue'
import ChatItem from '~/components/ChatItem.vue'

const state = reactive({ diffRebuild: 0, changes: null })
vi.mock('~/composables/useOmnod', () => ({ useOmnod: () => ({ state, nod: async () => ({ ok: true }) }) }))
vi.stubGlobal('useOmnod', () => ({ state, nod: async () => ({ ok: true }) }))
const { default: DiffView } = await import('~/components/DiffView.vue')

const global = { components: { NodBar, ChangeCounts } }
const file: ChangedFile = { path: 'a.ts', status: 'modified', add: 1, del: 0 }
const diff = (o: Partial<Diff> = {}): Diff => ({ path: 'a.ts', status: 'modified', staged: 'one\n', working: 'one\ntwo\n', ...o })

// The code view's switches are shared and stored: every test starts from the defaults.
function resetCodeView() {
  const code = useCodeView()
  code.setWrap(true)
  code.setNumbers(false)
  localStorage.clear()
}
beforeEach(resetCodeView)
afterEach(resetCodeView)

describe('DiffView', () => {
  it('a then-diff says "then" in its header, with no bar and no nod bar', () => {
    const w = mount(DiffView, { props: { path: 'a.ts', diff: diff({ then: true }), file: null, then: true }, global })
    expect(w.find('.nod-bar').exists()).toBe(false)
    expect(w.findAll('button').map(b => b.text())).not.toContain('✓ file')
    expect(w.find('.then-bar').exists()).toBe(false)
    expect(w.get('.diff-head').text()).toContain('then')
    // No live change now: no "Current diff".
    expect(w.find('.then-current').exists()).toBe(false)
    w.unmount()
  })

  it('offers "Current diff" while the file has a live change, and asks for it', async () => {
    const w = mount(DiffView, { props: { path: 'a.ts', diff: diff({ then: true }), file, then: true }, global })
    expect(w.find('.nod-bar').exists()).toBe(false)
    await w.get('.then-current').trigger('click')
    expect(w.emitted('current')).toHaveLength(1)
    w.unmount()
  })

  it('the live diff keeps its nod bar', () => {
    const w = mount(DiffView, { props: { path: 'a.ts', diff: diff({ stagedHash: 'h', workingHash: 'k' }), file }, global })
    expect(w.find('.nod-bar').exists()).toBe(true)
    expect(w.find('.then-bar').exists()).toBe(false)
    w.unmount()
  })

  it('wrap and line numbers follow Settings in the same editor', async () => {
    const code = useCodeView()
    const d = diff({ path: 'a.txt', staged: 'a\nb\nc\nd\n', working: 'a\nB\nc\nd\ne\n' })
    const w = mount(DiffView, { props: { path: 'a.txt', diff: d, file }, attachTo: document.body, global })
    await new Promise(r => setTimeout(r, 20))
    const view = EditorView.findFromDOM(w.find('.cm-editor').element as HTMLElement)!
    expect(w.find('.cm-lineNumbers').exists()).toBe(false)
    expect(w.find('.cm-content').classes()).toContain('cm-lineWrapping')
    code.setNumbers(true)
    await nextTick()
    expect(w.find('.cm-lineNumbers').exists()).toBe(true)
    code.setWrap(false)
    await nextTick()
    expect(w.find('.cm-content').classes()).not.toContain('cm-lineWrapping')
    expect(EditorView.findFromDOM(w.find('.cm-editor').element as HTMLElement)).toBe(view)
    code.setNumbers(false)
    code.setWrap(true)
    await nextTick()
    expect(w.find('.cm-lineNumbers').exists()).toBe(false)
    expect(w.find('.cm-content').classes()).toContain('cm-lineWrapping')
    expect(EditorView.findFromDOM(w.find('.cm-editor').element as HTMLElement)).toBe(view)
    w.unmount()
  })

  it('unchanged lines get the shade class; the shade rule skips changed lines', async () => {
    const d = diff({ path: 'a.txt', staged: 'a\nb\nc\nd\n', working: 'a\nB\nc\nd\ne\n' })
    const w = mount(DiffView, { props: { path: 'a.txt', diff: d, file }, attachTo: document.body, global })
    await new Promise(r => setTimeout(r, 20))
    const lines = w.findAll('.cm-content > .cm-line')
    // Line 2 is changed and even, so it may carry the shade class; the rule (not evaluated in
    // happy-dom) excludes it, so the diff's colour wins.
    expect(lines[1]!.classes()).toContain('cm-changedLine')
    expect(lines[3]!.classes()).toContain('cm-zebra')
    expect(lines[3]!.classes()).not.toContain('cm-changedLine')
    expect(ZEBRA_RULE).toContain(':not(.cm-changedLine)')
    w.unmount()
  })
})

describe('ChatItem change card', () => {
  const at = { staged: 'a'.repeat(40), working: 'b'.repeat(40) }
  it('a frozen card with a moment opens that moment; an older card opens the current diff', async () => {
    const w = mount(ChatItem, { props: { item: { k: 'change', id: 1, path: 'a.ts', add: 3, del: 1, at }, canRestart: false } })
    await w.get('button.change-card').trigger('click')
    expect(w.emitted('diff')).toEqual([['a.ts', at]])
    const old = mount(ChatItem, { props: { item: { k: 'change', id: 2, path: 'a.ts', add: 3, del: 1 }, canRestart: false } })
    await old.get('button.change-card').trigger('click')
    expect(old.emitted('diff')).toEqual([['a.ts']])
  })
})
