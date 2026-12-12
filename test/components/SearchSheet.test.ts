// The Search sheet (story 3.2, E03-REQ-05) in a fake DOM: the box, its toggles, grouped results.
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Find, SearchHit } from '~/composables/useOmnod'

const sent: { q: string, regex: boolean, matchCase: boolean }[] = []
let connected = true
const find = reactive<Find>({ nameQuery: '', query: '', files: null, filesState: 'idle', text: null, searching: null, regex: false, matchCase: false, nameRegex: false, nameMatchCase: false, folded: {} })
vi.mock('~/composables/useOmnod', () => ({
  useOmnod: () => ({
    setFindQuery: (q: string) => { find.query = q },
    setFindOption: (k: 'regex' | 'matchCase', on: boolean) => { find[k] = on },
    foldAll: (paths: string[] | null) => { find.folded = paths ? Object.fromEntries(paths.map(p => [p, true as const])) : {} },
    toggleFold: (p: string) => { if (find.folded[p]) delete find.folded[p]; else find.folded[p] = true },
    searchText: (q: string) => {
      if (!q.trim()) { find.text = null; return false }
      if (!connected) return false
      sent.push({ q, regex: find.regex, matchCase: find.matchCase })
      find.searching = q
      return true
    },
  }),
}))
const { default: SearchSheet } = await import('~/components/SearchSheet.vue')

/** The server's reply to the last search. */
function reply(hits: SearchHit[], o: { capped?: boolean, stopped?: boolean, invalid?: boolean, failed?: boolean } = {}) {
  const last = sent.at(-1)!
  find.searching = null
  find.folded = {}
  find.text = { q: last.q, regex: last.regex, matchCase: last.matchCase, hits, capped: !!o.capped, stopped: !!o.stopped, ...(o.invalid ? { invalid: true } : {}), ...(o.failed ? { failed: true } : {}) }
}
const hits: SearchHit[] = [
  { path: 'server/utils/changes.ts', line: 12, text: 'export const changeWatcher = new ChangeWatcher(hub)' },
  { path: 'server/utils/changes.ts', line: 40, text: '  changeWatcher.sync()' },
  { path: 'server/routes/_ws.ts', line: 7, text: 'changeWatcher.sync()' },
]
const mountSheet = () => mount(SearchSheet, { props: { find, project: '/p' }, attachTo: document.body })

describe('SearchSheet', () => {
  beforeEach(() => {
    sent.length = 0
    connected = true
    Object.assign(find, { query: '', text: null, searching: null, regex: false, matchCase: false, folded: {} })
  })

  it('searches on the keyboard search key, not while typing, and shows lines grouped by file', async () => {
    const w = mountSheet()
    const box = w.find('input[type="search"]')
    expect(box.attributes('enterkeyhint')).toBe('search')
    await box.setValue('changeWatcher')
    expect(sent).toEqual([])
    await box.trigger('keydown', { key: 'Enter' })
    expect(sent).toEqual([{ q: 'changeWatcher', regex: false, matchCase: false }])
    expect(w.text()).toContain('Searching…')
    reply(hits)
    await w.vm.$nextTick()
    const files = w.findAll('button.find-file')
    expect(files.map(b => b.attributes('aria-label'))).toEqual(['server/utils/changes.ts, 2 matches', 'server/routes/_ws.ts, 1 match'])
    expect(files[0]!.find('.find-count').text()).toBe('2')
    expect(w.findAll('.find-hit')).toHaveLength(3)
    // The match is marked; the line number shows.
    expect(w.find('.find-hit mark').text()).toBe('changeWatcher')
    expect(w.find('.find-hit .find-line').text()).toBe('12')
    w.unmount()
  })

  it('folds a file row\'s lines away and back', async () => {
    find.query = 'changeWatcher'
    sent.push({ q: 'changeWatcher', regex: false, matchCase: false })
    reply(hits)
    const w = mountSheet()
    const row = () => w.findAll('button.find-file')[0]!
    await row().trigger('click')
    expect(row().attributes('aria-expanded')).toBe('false')
    expect(w.findAll('.find-hit')).toHaveLength(1)
    await row().trigger('click')
    expect(w.findAll('.find-hit')).toHaveLength(3)
    w.unmount()
  })

  it('collapses and expands every file, those buttons shown only with results', async () => {
    const w = mountSheet()
    expect(w.find('button[aria-label="Collapse all"]').exists()).toBe(false)
    find.query = 'changeWatcher'
    sent.push({ q: 'changeWatcher', regex: false, matchCase: false })
    reply(hits)
    await w.vm.$nextTick()
    const collapse = w.find('button[aria-label="Collapse all"]')
    expect(collapse.attributes('aria-pressed')).toBeUndefined()
    await collapse.trigger('click')
    expect(w.findAll('.find-hit')).toHaveLength(0)
    expect(w.findAll('button.find-file').map(b => b.attributes('aria-expanded'))).toEqual(['false', 'false'])
    await w.find('button[aria-label="Expand all"]').trigger('click')
    expect(w.findAll('.find-hit')).toHaveLength(3)
    w.unmount()
  })

  it('says when the search failed', async () => {
    const w = mountSheet()
    await w.find('input[type="search"]').setValue('x')
    await w.find('input[type="search"]').trigger('keydown', { key: 'Enter' })
    reply([], { failed: true })
    await w.vm.$nextTick()
    expect(w.text()).toContain('Search failed')
    expect(w.text()).not.toContain('No lines match')
    w.unmount()
  })

  it('opens the file at the line tapped', async () => {
    find.query = 'changeWatcher'
    sent.push({ q: 'changeWatcher', regex: false, matchCase: false })
    reply(hits)
    const w = mountSheet()
    await w.findAll('.find-hit')[1]!.trigger('click')
    expect(w.emitted('open')![0]).toEqual(['server/utils/changes.ts', 40])
    w.unmount()
  })

  it('sends Pattern and Match case, searching again when results show; says when the pattern is not valid', async () => {
    const w = mountSheet()
    const pattern = w.find('button[aria-label="Pattern"]')
    const matchCase = w.find('button[aria-label="Match case"]')
    expect(pattern.attributes('aria-pressed')).toBe('false')
    expect(matchCase.attributes('aria-pressed')).toBe('false')
    await w.find('input[type="search"]').setValue('(')
    await pattern.trigger('click')
    // Nothing searched yet: a toggle alone does not search.
    expect(sent).toEqual([])
    await w.find('input[type="search"]').trigger('keydown', { key: 'Enter' })
    expect(sent.at(-1)).toEqual({ q: '(', regex: true, matchCase: false })
    reply([], { invalid: true })
    await w.vm.$nextTick()
    expect(w.text()).toContain('Not a valid pattern')
    expect(w.find('.find-hit').exists()).toBe(false)
    await matchCase.trigger('click')
    expect(matchCase.attributes('aria-pressed')).toBe('true')
    expect(sent.at(-1)).toEqual({ q: '(', regex: true, matchCase: true })
    w.unmount()
  })

  it('says when the list is capped or stopped, and when nothing matches', async () => {
    const w = mountSheet()
    await w.find('input[type="search"]').setValue('const')
    await w.find('input[type="search"]').trigger('keydown', { key: 'Enter' })
    reply(hits, { capped: true, stopped: true })
    await w.vm.$nextTick()
    expect(w.text()).toContain('Showing the first 3')
    expect(w.text()).toContain('Search stopped early')
    await w.find('input[type="search"]').trigger('keydown', { key: 'Enter' })
    reply([])
    await w.vm.$nextTick()
    expect(w.text()).toContain('No lines match')
    w.unmount()
  })

  it('searches nothing for space-only text, and an edited text hides the old results until searched', async () => {
    const w = mountSheet()
    await w.find('input[type="search"]').setValue('  ')
    await w.find('input[type="search"]').trigger('keydown', { key: 'Enter' })
    expect(sent).toEqual([])
    await w.find('input[type="search"]').setValue('changeWatcher')
    await w.find('input[type="search"]').trigger('keydown', { key: 'Enter' })
    reply(hits)
    await w.find('input[type="search"]').setValue('changeWatcherX')
    expect(w.find('.find-hit').exists()).toBe(false)
    w.unmount()
  })

  it('keeps the text and results when opened again', () => {
    find.query = 'changeWatcher'
    sent.push({ q: 'changeWatcher', regex: false, matchCase: false })
    reply(hits)
    const w = mountSheet()
    expect((w.find('input[type="search"]').element as HTMLInputElement).value).toBe('changeWatcher')
    expect(w.findAll('.find-hit')).toHaveLength(3)
    w.unmount()
  })

  it('says when it could not send', async () => {
    connected = false
    const w = mountSheet()
    await w.find('input[type="search"]').setValue('x')
    await w.find('input[type="search"]').trigger('keydown', { key: 'Enter' })
    expect(w.text()).toContain('Not connected.')
    w.unmount()
  })
})
