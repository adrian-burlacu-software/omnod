// A change card's then-diff (story 2.4) in a fake DOM: history, so no nod bar; "Current diff" only
// while the file has a live change. The live diff keeps its nod bar.
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { describe, expect, it, vi } from 'vitest'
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
