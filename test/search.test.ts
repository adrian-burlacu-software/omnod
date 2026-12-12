// Find in the project's text (story 3.2, E03-REQ-05): git grep in temp repos and plain folders.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clipLine, MAX_HITS, searchMessage, searchText } from '../server/utils/search'

const hasGit = spawnSync('git', ['--version']).status === 0
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout
}

/** A project: tracked, untracked, ignored and binary files, odd text, and a link out. */
function project(withGit: boolean) {
  const top = mkdtempSync(join(tmpdir(), 'omnod-search-'))
  const root = join(top, 'proj')
  mkdirSync(join(root, 'server', 'utils'), { recursive: true })
  mkdirSync(join(root, 'build'))
  writeFileSync(join(root, '.gitignore'), 'build/\n')
  writeFileSync(join(root, 'server', 'utils', 'session.ts'), 'const a = 1\n  this.freezeChanges(ids)\nprivate freezeChanges(ids) {}\n')
  writeFileSync(join(root, 'notes.md'), 'Use -e and --no-index here.\n$(x) is not run\nFREEZECHANGES shouts\n')
  writeFileSync(join(root, 'build', 'out.js'), 'freezeChanges in a build file\n')
  writeFileSync(join(root, 'img.bin'), Buffer.from('freezeChanges\0\x01\x02'))
  writeFileSync(join(top, 'secret.txt'), 'freezeChanges outside\n')
  symlinkSync(join(top, 'secret.txt'), join(root, 'out.txt'))
  if (withGit) {
    git(root, 'init', '-q')
    git(root, 'add', 'server', '.gitignore')
    git(root, 'commit', '-qm', 'init')
  }
  return root
}

describe.runIf(hasGit)('searchText (E03-REQ-05)', () => {
  for (const withGit of [true, false]) {
    describe(withGit ? 'in a git repo' : 'outside git (--no-index)', () => {
      it('lists each matching line with path and line number; tracked and untracked, never ignored, binary or outside', async () => {
        const root = project(withGit)
        const r = await searchText(root, 'freezeChanges', { matchCase: true })
        expect(r.capped).toBe(false)
        expect(r.stopped).toBe(false)
        expect(r.hits).toEqual([
          { path: 'server/utils/session.ts', line: 2, text: '  this.freezeChanges(ids)' },
          { path: 'server/utils/session.ts', line: 3, text: 'private freezeChanges(ids) {}' },
        ])
      })

      it('matches any case, or exact case with Match case on', async () => {
        const root = project(withGit)
        const any = await searchText(root, 'freezechanges')
        expect(any.hits.map(h => `${h.path}:${h.line}`)).toEqual(['notes.md:3', 'server/utils/session.ts:2', 'server/utils/session.ts:3'])
        expect((await searchText(root, 'freezechanges', { matchCase: true })).hits).toEqual([])
        const exact = await searchText(root, 'FREEZECHANGES', { matchCase: true })
        expect(exact.hits.map(h => `${h.path}:${h.line}`)).toEqual(['notes.md:3'])
      })

      it('takes a regular expression with Pattern on, and says when it is not one', async () => {
        const root = project(withGit)
        const r = await searchText(root, 'freeze\\w+', { regex: true, matchCase: true })
        expect(r.hits.map(h => `${h.path}:${h.line}`)).toEqual(['server/utils/session.ts:2', 'server/utils/session.ts:3'])
        expect(r.invalid).toBeUndefined()
        expect(await searchText(root, '(', { regex: true })).toEqual({ hits: [], capped: false, stopped: false, invalid: true })
        // Off, the same text is plain text.
        expect((await searchText(root, '(', {})).invalid).toBeUndefined()
        expect((await searchText(root, 'freeze\\w+')).hits).toEqual([])
      })

      it('searches option-looking and shell-looking text as text', async () => {
        const root = project(withGit)
        expect((await searchText(root, '-e')).hits).toEqual([{ path: 'notes.md', line: 1, text: 'Use -e and --no-index here.' }])
        expect((await searchText(root, '--no-index')).hits).toEqual([{ path: 'notes.md', line: 1, text: 'Use -e and --no-index here.' }])
        expect((await searchText(root, '$(x)')).hits).toEqual([{ path: 'notes.md', line: 2, text: '$(x) is not run' }])
        // Not a pattern: the dot is a dot.
        expect((await searchText(root, 'a.1')).hits).toEqual([])
      })
    })
  }

  it('in a project inside a repo, paths stay relative to the project', async () => {
    const root = project(true)
    const r = await searchText(join(root, 'server'), 'freezeChanges')
    expect(r.hits.map(h => h.path)).toEqual(['utils/session.ts', 'utils/session.ts'])
  })

  it('says when git failed, apart from a refused pattern', async () => {
    expect(await searchText('/nonexistent-omnod-folder', 'x')).toEqual({ hits: [], capped: false, stopped: false, failed: true })
    expect(await searchText('/nonexistent-omnod-folder', '(', { regex: true })).toMatchObject({ failed: true })
    expect((await searchText(project(true), '(', { regex: true })).failed).toBeUndefined()
  })

  it('searches nothing for empty or space-only text', async () => {
    const root = project(true)
    for (const q of ['', ' ', '   \t']) expect(await searchText(root, q)).toEqual({ hits: [], capped: false, stopped: false })
  })

  it(`lists at most ${MAX_HITS} lines and says it is capped`, async () => {
    const root = project(true)
    writeFileSync(join(root, 'many.ts'), 'const x = 1\n'.repeat(MAX_HITS + 50))
    const r = await searchText(root, 'const')
    expect(r.hits).toHaveLength(MAX_HITS)
    expect(r.capped).toBe(true)
    // Exactly the cap is not "capped".
    writeFileSync(join(root, 'many.ts'), 'unique_word\n'.repeat(MAX_HITS))
    const e = await searchText(root, 'unique_word')
    expect(e.hits).toHaveLength(MAX_HITS)
    expect(e.capped).toBe(false)
  })

  it('stops after its time with what it has, and when asked to', async () => {
    const root = project(true)
    const r = await searchText(root, 'freezeChanges', { timeoutMs: 0 })
    expect(r.stopped).toBe(true)
    const ac = new AbortController()
    ac.abort()
    expect((await searchText(root, 'freezeChanges', { signal: ac.signal })).stopped).toBe(true)
  })

  it('cuts a long line around the match', async () => {
    const root = project(true)
    writeFileSync(join(root, 'min.js'), `${'a'.repeat(5000)}needle${'b'.repeat(5000)}\n`)
    const [h] = (await searchText(root, 'needle')).hits
    expect(h!.text.length).toBeLessThanOrEqual(202)
    expect(h!.text).toContain('needle')
    expect(h!.text.startsWith('…')).toBe(true)
    expect(h!.text.endsWith('…')).toBe(true)
  })

  it('answers the phone with its rid and text, and nothing without a project', async () => {
    const root = project(true)
    expect(await searchMessage(root, { q: 'freezeChanges', rid: 7 })).toMatchObject({ t: 'search', rid: 7, q: 'freezeChanges', regex: false, matchCase: false, hits: expect.any(Array) })
    expect(await searchMessage(root, { q: 'freezechanges', rid: 10, matchCase: true, regex: true })).toMatchObject({ regex: true, matchCase: true, hits: [] })
    expect(await searchMessage(null, { q: 'x', rid: 8 })).toEqual({ t: 'search', rid: 8, q: 'x', regex: false, matchCase: false, hits: [], capped: false, stopped: false })
    expect(await searchMessage(root, { q: 42, rid: 9 })).toMatchObject({ q: '', hits: [] })
  })
})

describe('clipLine', () => {
  it('keeps short lines and cuts long ones around the first match', () => {
    expect(clipLine('short', 3)).toBe('short')
    const s = clipLine(`${'x'.repeat(300)}Hit${'y'.repeat(300)}`, 300)
    expect(s).toContain('Hit')
    expect(s.startsWith('…') && s.endsWith('…')).toBe(true)
    expect(clipLine(`Hit${'y'.repeat(300)}`, 0).startsWith('Hit')).toBe(true)
  })
})
