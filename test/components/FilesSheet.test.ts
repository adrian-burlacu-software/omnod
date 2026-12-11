// The Files sheet (E03-REQ-01, INV-7) in a fake DOM: dots follow the Changes list without a reload.
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Changes } from '~/composables/useOmnod'

const listed: string[] = []
const state = reactive({ busy: false })
vi.mock('~/composables/useOmnod', () => ({
  useOmnod: () => ({ state, listDir: (d: string) => { listed.push(d) }, toggleDir: () => {} }),
}))
const { default: FilesSheet } = await import('~/components/FilesSheet.vue')

const tree = {
  '': { entries: [{ name: 'server', kind: 'dir' as const }, { name: 'a.ts', kind: 'file' as const }, { name: 'b.ts', kind: 'file' as const }] },
  'server': { entries: [{ name: 'x.ts', kind: 'file' as const }] },
}
const changes = (...paths: string[]): Changes => ({ repo: true, files: paths.map(path => ({ path, status: 'modified', add: 1, del: 0 })) })
const row = (w: ReturnType<typeof mount>, name: string) => w.findAll('.ftree button').find(b => b.find('.ftree-name').text() === name)!

describe('FilesSheet', () => {
  beforeEach(() => { listed.length = 0; state.busy = false })

  it('gives a file its dot when the Changes list gains it, and its folder one too (INV-7)', async () => {
    const w = mount(FilesSheet, { props: { tree, expanded: { server: true }, changes: changes(), project: '/p' }, attachTo: document.body })
    expect(w.findAll('.cdot')).toHaveLength(0)
    await w.setProps({ changes: changes('a.ts') })
    expect(row(w, 'a.ts').find('.cdot').exists()).toBe(true)
    expect(row(w, 'b.ts').find('.cdot').exists()).toBe(false)
    await w.setProps({ changes: changes('a.ts', 'server/x.ts') })
    expect(row(w, 'server/').find('.cdot').exists()).toBe(true)
    expect(row(w, 'x.ts').find('.cdot').exists()).toBe(true)
    expect(row(w, 'server/').attributes('aria-label')).toBe('server, folder, has changes')
    w.unmount()
  })

  it('lists the visible folders on open, when the changed files change and when the turn ends; not for counts', async () => {
    const expanded = { server: true, 'node_modules/x': true } as Record<string, true>
    const w = mount(FilesSheet, { props: { tree, expanded, changes: changes('a.ts'), project: '/p' } })
    expect(listed).toEqual(['', 'server'])
    listed.length = 0
    await w.setProps({ changes: { repo: true, files: [{ path: 'a.ts', status: 'modified', add: 5, del: 2, changing: true }] } })
    expect(listed).toEqual([])
    await w.setProps({ changes: changes('a.ts', 'b.ts') })
    expect(listed).toEqual(['', 'server'])
    listed.length = 0
    state.busy = true
    await w.vm.$nextTick()
    state.busy = false
    await w.vm.$nextTick()
    expect(listed).toEqual(['', 'server'])
    w.unmount()
  })
})
