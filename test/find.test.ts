// The Files sheet's name box (story 3.2, E03-REQ-04): the file's own name only, never its folders,
// by Pattern and Match case; names starting with the text first, then shorter names.
// And the Search sheet's marks and grouping.
import { describe, expect, it } from 'vitest'
import { groupHits, markParts, matchFiles, MAX_NAME_HITS } from '../app/utils/find'

const files = [
  'app/app.vue',
  'app/components/DiffView.vue',
  'app/components/FileTabs.vue',
  'app/components/FileView.vue',
  'app/components/NodBar.vue',
  'server/utils/nod.ts',
  'server/utils/session.ts',
  'test/components/NodBar.test.ts',
  'test/nod.test.ts',
  'README.md',
]

describe('matchFiles (E03-REQ-04)', () => {
  const names = (q: string, o = { regex: false, matchCase: false }) => {
    const r = matchFiles(files, q, o)
    return 'invalid' in r ? 'invalid' : r.files
  }
  const RE = { regex: true, matchCase: false }

  it('finds a file by part of its own name, any case', () => {
    expect(names('nodb')).toEqual(['app/components/NodBar.vue', 'test/components/NodBar.test.ts'])
    expect(names('README')).toEqual(['README.md'])
    expect(names('readme')).toEqual(['README.md'])
  })

  it('matches the name only, never the folders above it', () => {
    expect(names('utils')).toEqual([])
    expect(names('components')).toEqual([])
    expect(names('app')).toEqual(['app/app.vue'])
  })

  it('takes no letters out of order', () => {
    expect(names('fvw')).toEqual([])
    // A run inside a name still counts: DiffView holds `fview`.
    expect(names('fview')).toEqual(['app/components/DiffView.vue'])
    expect(names('fileview')).toEqual(['app/components/FileView.vue'])
  })

  it('lists names starting with the text first, then shorter names, then tree order', () => {
    expect(names('nod')).toEqual(['server/utils/nod.ts', 'app/components/NodBar.vue', 'test/nod.test.ts', 'test/components/NodBar.test.ts'])
    expect(matchFiles(['b/xabc.ts', 'a/xabc.ts', 'c/abcdef.ts', 'd/zabc.ts'], 'abc')).toEqual({ files: ['c/abcdef.ts', 'a/xabc.ts', 'b/xabc.ts', 'd/zabc.ts'], more: false })
  })

  it('matches case exactly with Match case on', () => {
    expect(names('nodbar', { regex: false, matchCase: true })).toEqual([])
    expect(names('NodBar', { regex: false, matchCase: true })).toHaveLength(2)
  })

  it('takes the text as typed with Pattern off, a regular expression with it on', () => {
    expect(names('.vue')).toEqual(['app/app.vue', 'app/components/NodBar.vue', 'app/components/DiffView.vue', 'app/components/FileTabs.vue', 'app/components/FileView.vue'])
    expect(names('^n.*\\.ts$', RE)).toEqual(['server/utils/nod.ts', 'test/nod.test.ts', 'test/components/NodBar.test.ts'])
    expect(names('(', RE)).toBe('invalid')
    expect(names('(')).toEqual([])
  })

  it('says nothing for no match or empty text, and lists at most 50', () => {
    expect(names('zzqx')).toEqual([])
    expect(names('  ')).toEqual([])
    const many = Array.from({ length: 80 }, (_, i) => `f${i}.ts`)
    const r = matchFiles(many, 'f') as { files: string[], more: boolean }
    expect(r.files).toHaveLength(MAX_NAME_HITS)
    expect(r.more).toBe(true)
    expect(matchFiles(many.slice(0, MAX_NAME_HITS), 'f')).toMatchObject({ more: false })
  })
})

describe('markParts', () => {
  const parts = (r: { text: string, hit: boolean }[]) => r.map(p => (p.hit ? `[${p.text}]` : p.text)).join('')
  it('marks every match, any case unless Match case is on', () => {
    expect(parts(markParts('a Foo foo', 'foo'))).toBe('a [Foo] [foo]')
    expect(parts(markParts('a Foo foo', 'foo', { regex: false, matchCase: true }))).toBe('a Foo [foo]')
  })
  it('takes the text as typed unless Pattern is on', () => {
    expect(parts(markParts('a.b axb', 'a.b'))).toBe('[a.b] axb')
    expect(parts(markParts('a.b axb', 'a.b', { regex: true, matchCase: false }))).toBe('[a.b] [axb]')
    expect(parts(markParts('freezeChanges(x)', 'freeze\\w+', { regex: true, matchCase: false }))).toBe('[freezeChanges](x)')
    // One it cannot read marks nothing.
    expect(parts(markParts('a (b', '(', { regex: true, matchCase: false }))).toBe('a (b')
  })
})

describe('groupHits', () => {
  it('groups lines by file, in the order listed', () => {
    const hits = [{ path: 'a.ts', line: 1 }, { path: 'a.ts', line: 9 }, { path: 'b.ts', line: 2 }]
    expect(groupHits(hits)).toEqual([{ path: 'a.ts', hits: [hits[0], hits[1]] }, { path: 'b.ts', hits: [hits[2]] }])
  })
})
