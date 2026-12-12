// A tool step in chat (the user, 2026-12-12): folded to one line, a tap unfolds the whole call and its output.
// ChatItem reads useOmnod through Nuxt's auto-import: a global stands in for it here.
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { Item } from '~/composables/useOmnod'

vi.stubGlobal('useOmnod', () => ({ state: reactive({ changes: null }) }))
const { default: ChatItem } = await import('~/components/ChatItem.vue')

const command = 'set -e\ncd src\nls -la\necho done\nexit 0'
const mountStep = (item: Item) => mount(ChatItem, { props: { item: reactive(item) as Item, canRestart: false }, global: { stubs: { ErrorCard: true } } })

describe('ChatItem tool steps', () => {
  it('T1: folded shows the one line; a tap shows every line of the command and the output; a second tap folds', async () => {
    const w = mountStep({ k: 'step', id: 1, text: '▸ Bash set -e', tool: { name: 'Bash', input: command, output: 'a.ts\nb.ts' } })
    const btn = w.get('button.step-toggle')
    expect(btn.text()).toBe('▸ Bash set -e')
    expect(btn.attributes('aria-expanded')).toBe('false')
    expect(w.find('.step-details').exists()).toBe(false)
    await btn.trigger('click')
    expect(btn.attributes('aria-expanded')).toBe('true')
    expect(w.get('.step-in').text()).toBe(command)
    expect(w.get('.step-out').text()).toBe('a.ts\nb.ts')
    expect(w.text()).not.toContain('Running…')
    expect(w.text()).not.toContain('Output cut')
    // Each block is named for screen readers by a visually hidden line just before it.
    expect(w.get('.step-in').element.previousElementSibling?.className).toBe('sr-only')
    expect(w.get('.step-in').element.previousElementSibling?.textContent).toBe('Input')
    expect(w.get('.step-out').element.previousElementSibling?.textContent).toBe('Output')
    await btn.trigger('click')
    expect(btn.attributes('aria-expanded')).toBe('false')
    expect(w.find('.step-details').exists()).toBe(false)
  })

  it('T4: still running says Running…; the output appears when it comes', async () => {
    const item = reactive({ k: 'step', id: 2, text: '▸ Bash set -e', tool: { name: 'Bash', input: command, running: true } }) as Extract<Item, { k: 'step' }>
    const w = mount(ChatItem, { props: { item, canRestart: false }, global: { stubs: { ErrorCard: true } } })
    await w.get('button.step-toggle').trigger('click')
    expect(w.get('.step-in').text()).toBe(command)
    expect(w.text()).toContain('Running…')
    delete item.tool!.running
    item.tool!.output = 'done'
    await w.vm.$nextTick()
    expect(w.text()).not.toContain('Running…')
    expect(w.get('.step-out').text()).toBe('done')
  })

  it('T2, T3: a cut output says so; an error is marked', async () => {
    const w = mountStep({ k: 'step', id: 3, text: '▸ Bash x', tool: { name: 'Bash', input: 'x', output: 'boom', error: true, cut: true } })
    await w.get('button.step-toggle').trigger('click')
    expect(w.get('.step-out').classes()).toContain('err')
    expect(w.get('.step-label.err').text()).toBe('Error')
    expect(w.text()).toContain('Output cut')
  })

  it('a step that never got a result shows its input only', async () => {
    const w = mountStep({ k: 'step', id: 4, text: '▸ Bash x', tool: { name: 'Bash', input: 'x' } })
    await w.get('button.step-toggle').trigger('click')
    expect(w.find('.step-out').exists()).toBe(false)
    expect(w.text()).not.toContain('Running…')
  })

  it('T5: a step without details (an older transcript) is the plain line, not a button', () => {
    const w = mountStep({ k: 'step', id: 5, text: '▸ Bash ls' })
    expect(w.find('button').exists()).toBe(false)
    expect(w.get('.step').text()).toBe('▸ Bash ls')
  })
})
