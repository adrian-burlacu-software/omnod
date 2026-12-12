// A `git add` landing between scanChanges' status and its counts once listed every changed file
// with no counts, which froze a burst of empty change cards. The scan must notice and redo itself.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const hook = vi.hoisted(() => ({ afterFirstStatus: null as null | (() => void), afterEachStatus: null as null | (() => void) }))
vi.mock('../server/utils/git', async (orig) => {
  const real: any = await orig()
  return {
    ...real,
    gitBuffer: async (cwd: string, args: string[], o?: unknown) => {
      const out = await real.gitBuffer(cwd, args, o)
      if (args[0] === 'status' && hook.afterFirstStatus) { const f = hook.afterFirstStatus; hook.afterFirstStatus = null; f() }
      if (args[0] === 'status' && hook.afterEachStatus) hook.afterEachStatus()
      return out
    },
  }
})
const { ChangeWatcher, scanChanges } = await import('../server/utils/changes')

const hasGit = spawnSync('git', ['--version']).status === 0
const git = (cwd: string, ...a: string[]) => spawnSync('git', a, { cwd, encoding: 'utf8' })

describe.runIf(hasGit)('scanChanges while the index moves', () => {
  it('never lists files with empty counts when they were staged between status and counts', async () => {
    const root = mkdtempSync(join(tmpdir(), 'omnod-race-'))
    git(root, 'init', '-q')
    git(root, 'config', 'user.email', 't@t')
    git(root, 'config', 'user.name', 't')
    writeFileSync(join(root, 'a.ts'), 'one\n')
    writeFileSync(join(root, 'b.ts'), 'one\n')
    git(root, 'add', '-A')
    git(root, 'commit', '-qm', 'base')
    writeFileSync(join(root, 'a.ts'), 'one\ntwo\n')
    writeFileSync(join(root, 'b.ts'), 'one\ntwo\n')
    hook.afterFirstStatus = () => { git(root, 'add', '-A') }
    const files = await scanChanges(root, '')
    // The redone scan sees the files staged: nothing left to review, so nothing listed.
    expect(files).toEqual([])
  })

  it('makes no change for files whose counts never settle, however often the index moves', async () => {
    const root = mkdtempSync(join(tmpdir(), 'omnod-race2-'))
    git(root, 'init', '-q')
    git(root, 'config', 'user.email', 't@t')
    git(root, 'config', 'user.name', 't')
    writeFileSync(join(root, 'a.ts'), 'one\n')
    git(root, 'add', '-A')
    git(root, 'commit', '-qm', 'base')
    const sent: any[] = []
    const w = new ChangeWatcher({ size: 1, broadcast: (m: unknown) => { sent.push(m) }, send: () => {} } as any, 60_000)
    const fresh: string[][] = []
    w.on('fresh', (p: string[]) => fresh.push(p))
    w.setRoot(root)
    await w.tick()
    // The user's edit, unstaged: then every status is followed by a stage or an unstage, so
    // no scan ever sees the counts agree with the status.
    writeFileSync(join(root, 'a.ts'), 'one\ntwo\n')
    let staged = false
    hook.afterEachStatus = () => { git(root, staged ? 'reset' : 'add', ...(staged ? ['-q'] : ['-A'])); staged = !staged }
    await w.tick()
    hook.afterEachStatus = null
    expect(fresh).toEqual([])
    w.stop()
  })
})
