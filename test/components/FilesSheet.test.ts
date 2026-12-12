// The Files sheet (E03-REQ-01, INV-7) in a fake DOM: dots follow the Changes list without a reload.
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Changes, Find } from '~/composables/useOmnod'

const listed: string[] = []
const state = reactive({ busy: false })
const loads: number[] = []
const find = reactive<Find>({ nameQuery: '', query: '', files: null, filesState: 'idle', text: null, searching: null, regex: false, matchCase: false, nameRegex: false, nameMatchCase: false, folded: {} })
vi.mock('~/composables/useOmnod', () => ({
  useOmnod: () => ({
    state, listDir: (d: string) => { listed.push(d) }, toggleDir: () => {},
    setNameQuery: (q: string) => { find.nameQuery = q },
    setFindOption: (k: 'nameRegex' | 'nameMatchCase', on: boolean) => { find[k] = on },
    loadFindFiles: () => { loads.push(1) },
  }),
}))
const { default: FilesSheet } = await import('~/components/FilesSheet.vue')

const tree = {
  '': { entries: [{ name: 'server', kind: 'dir' as const }, { name: 'a.ts', kind: 'file' as const }, { name: 'b.ts', kind: 'file' as const }] },
  'server': { entries: [{ name: 'x.ts', kind: 'file' as const }] },
}
const changes = (...paths: string[]): Changes => ({ repo: true, files: paths.map(path => ({ path, status: 'modified', add: 1, del: 0 })) })
const row = (w: ReturnType<typeof mount>, name: string) => w.findAll('.ftree button').find(b => b.find('.ftree-name').text() === name)!

describe('FilesSheet', () => {
  beforeEach(() => {
    listed.length = 0
    loads.length = 0
    state.busy = false
    Object.assign(find, { nameQuery: '', files: null, filesState: 'idle', nameRegex: false, nameMatchCase: false })
  })

  it('gives a file its dot when the Changes list gains it, and its folder one too (INV-7)', async () => {
    const w = mount(FilesSheet, { props: { tree, expanded: { server: true }, changes: changes(), project: '/p', find }, attachTo: document.body })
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
    const w = mount(FilesSheet, { props: { tree, expanded, changes: changes('a.ts'), project: '/p', find } })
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

  it('filters by the file\'s own name as the user types (E03-REQ-04): matches replace the tree, clearing brings it back', async () => {
    find.files = { project: '/p', list: ['app/app.vue', 'app/components/NodBar.vue', 'app/components/FileView.vue', 'server/utils/nod.ts', 'test/components/NodBar.test.ts', 'README.md'], truncated: false }
    find.filesState = 'ready'
    const w = mount(FilesSheet, { props: { tree, expanded: {}, changes: changes(), project: '/p', find } })
    const box = w.find('input[type="search"]')
    expect(box.attributes('aria-label')).toBe('Find files by name')
    await box.setValue('nodb')
    expect(loads.length).toBeGreaterThan(0)
    expect(w.find('.ftree').exists()).toBe(false)
    const names = w.findAll('.find-list button').map(b => b.attributes('aria-label'))
    expect(names).toEqual(['app/components/NodBar.vue, file', 'test/components/NodBar.test.ts, file'])
    // The match is marked in the name.
    expect(w.find('.find-list mark').text()).toBe('NodB')
    await w.find('.find-list button').trigger('click')
    expect(w.emitted('open')![0]).toEqual(['app/components/NodBar.vue'])
    // Not a folder's name.
    await box.setValue('utils')
    expect(w.text()).toContain('No files match')
    await box.setValue('zzqx')
    expect(w.text()).toContain('No files match')
    await w.find('button[aria-label="Clear name"]').trigger('click')
    expect(find.nameQuery).toBe('')
    expect(w.find('.ftree').exists()).toBe(true)
    w.unmount()
  })

  it('says when the list is cut at 50, and when the file list itself was cut', async () => {
    find.files = { project: '/p', list: Array.from({ length: 60 }, (_, i) => `f${i}.ts`), truncated: true }
    find.filesState = 'ready'
    find.nameQuery = 'f'
    const w = mount(FilesSheet, { props: { tree, expanded: {}, changes: changes(), project: '/p', find } })
    expect(w.findAll('.find-list button')).toHaveLength(50)
    expect(w.text()).toContain('Showing the first 50')
    expect(w.text()).toContain('Only the first 60 files are searched')
    await w.find('input[type="search"]').setValue('zzqx')
    expect(w.text()).toContain('No files match')
    expect(w.text()).toContain('Only the first 60 files are searched')
    w.unmount()
  })

  it('has its own Pattern and Match case toggles', async () => {
    find.files = { project: '/p', list: ['app/components/NodBar.vue', 'server/utils/nod.ts'], truncated: false }
    find.filesState = 'ready'
    const w = mount(FilesSheet, { props: { tree, expanded: {}, changes: changes(), project: '/p', find } })
    const box = w.find('input[type="search"]')
    const pattern = w.find('button[aria-label="Pattern"]')
    const matchCase = w.find('button[aria-label="Match case"]')
    expect(pattern.attributes('aria-pressed')).toBe('false')
    await box.setValue('^nod\\.')
    expect(w.text()).toContain('No files match')
    await pattern.trigger('click')
    expect(find.nameRegex).toBe(true)
    expect(w.findAll('.find-list button').map(b => b.attributes('aria-label'))).toEqual(['server/utils/nod.ts, file'])
    await box.setValue('(')
    expect(w.text()).toContain('Not a valid pattern')
    expect(w.find('.find-list').exists()).toBe(false)
    await pattern.trigger('click')
    await box.setValue('nodbar')
    expect(w.findAll('.find-list button')).toHaveLength(1)
    await matchCase.trigger('click')
    expect(find.nameMatchCase).toBe(true)
    expect(w.text()).toContain('No files match')
    w.unmount()
  })

  it('keeps the name and its matches when the sheet is opened again', async () => {
    find.files = { project: '/p', list: ['app/components/NodBar.vue'], truncated: false }
    find.filesState = 'ready'
    find.nameQuery = 'nodb'
    const w = mount(FilesSheet, { props: { tree, expanded: {}, changes: changes(), project: '/p', find } })
    expect((w.find('input[type="search"]').element as HTMLInputElement).value).toBe('nodb')
    expect(w.findAll('.find-list button')).toHaveLength(1)
    w.unmount()
  })
})
