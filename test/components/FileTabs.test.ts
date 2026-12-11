// The file view's tabs (E03-REQ-03) in a fake DOM.
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import FileTabs from '~/components/FileTabs.vue'

const tabs = (w: ReturnType<typeof mount>) => w.findAll('[role="tab"]')

describe('FileTabs', () => {
  it('shows a tab per open file in the order opened, the showing one selected', async () => {
    const w = mount(FileTabs, { props: { files: ['a.ts'], current: 'a.ts' } })
    expect(tabs(w).map(t => t.text())).toEqual(['a.ts'])
    await w.setProps({ files: ['a.ts', 'src/b.ts'], current: 'src/b.ts' })
    expect(tabs(w).map(t => t.text())).toEqual(['a.ts', 'b.ts'])
    expect(tabs(w).map(t => t.attributes('aria-selected'))).toEqual(['false', 'true'])
    expect(tabs(w)[1]!.attributes('aria-label')).toBe('src/b.ts')
    await w.setProps({ files: ['a.ts'], current: 'a.ts' })
    expect(tabs(w).map(t => t.attributes('aria-selected'))).toEqual(['true'])
  })

  it('emits select and close with the file', async () => {
    const w = mount(FileTabs, { props: { files: ['a.ts', 'b.ts'], current: 'a.ts' } })
    await tabs(w)[1]!.trigger('click')
    await w.get('[aria-label="Close b.ts"]').trigger('click')
    expect(w.emitted('select')).toEqual([['b.ts']])
    expect(w.emitted('close')).toEqual([['b.ts']])
  })

  it('names the folder only when two open files share a name', () => {
    const w = mount(FileTabs, { props: { files: ['a/x.ts', 'b/x.ts', 'y.ts'], current: 'y.ts' } })
    expect(tabs(w).map(t => t.find('.ftab-dir').exists() ? t.get('.ftab-dir').text() : null)).toEqual(['a', 'b', null])
  })
})
