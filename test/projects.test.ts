// E02-REQ-11 (New project) and E02-REQ-12 (git set up by itself): every row of the story's matrix,
// against temp roots.
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createProject, ensureGit, NAME_RULE, projectsRoot } from '../server/utils/projects'
import { sessionManager } from '../server/utils/sessions'
import { changeWatcher } from '../server/utils/changes'
import { hub } from '../server/utils/hub'

const FAKE = new URL('./fake-claude.mjs', import.meta.url).pathname
const saved = { home: process.env.HOME, bin: process.env.OMNOD_CLAUDE, root: process.env.OMNOD_PROJECTS }
const tmp = (p: string) => realpathSync(mkdtempSync(join(tmpdir(), p)))
const git = (cwd: string, ...args: string[]) => spawnSync('git', args, { cwd, encoding: 'utf8' })
const got: any[] = []
const REAL_GIT = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim()
/** A `git` on PATH that runs `body` (sh) first and otherwise hands over to the real git. */
function fakeGit(body: string) {
  const bin = tmp('omnod-fake-git-')
  writeFileSync(join(bin, 'git'), `#!/bin/sh\n${body}\nexec ${REAL_GIT} "$@"\n`)
  chmodSync(join(bin, 'git'), 0o755)
  return `${bin}:${process.env.PATH}`
}
const withPath = async <T>(path: string, f: () => Promise<T>) => {
  const was = process.env.PATH
  process.env.PATH = path
  try { return await f() } finally { process.env.PATH = was }
}
const until = async (cond: () => boolean, ms = 8000) => {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise(r => setTimeout(r, 10))
  }
}

let root: string
beforeEach(() => {
  root = tmp('omnod-proj-root-')
  process.env.OMNOD_PROJECTS = root
  process.env.OMNOD_CLAUDE = FAKE
  got.length = 0
  hub.add({ id: 'test-peer', send: (d: string) => { got.push(JSON.parse(d)) } })
})
afterEach(async () => {
  hub.remove('test-peer')
  await sessionManager.stopAll()
  for (const [k, v] of [['HOME', saved.home], ['OMNOD_CLAUDE', saved.bin], ['OMNOD_PROJECTS', saved.root]] as const) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

describe('createProject (E02-REQ-11)', () => {
  it('creates <root>/demo with git, no remote, nothing else; opened, Chat ready, no changes', async () => {
    expect(projectsRoot()).toBe(root)
    const made = await createProject('demo')
    expect(made).toEqual({ path: join(root, 'demo') })
    const dir = join(root, 'demo')
    expect(readdirSync(dir)).toEqual(['.git'])
    expect(git(dir, 'remote').stdout).toBe('')
    expect(git(dir, 'rev-parse', '--verify', '-q', 'HEAD').status).not.toBe(0) // no commit

    expect(await sessionManager.openProject(dir)).toBeNull()
    expect(got.find(m => m.t === 'hello')?.project).toEqual({ name: 'demo', path: dir })
    expect(got.some(m => m.t === 'notice')).toBe(false) // git was already there
    expect(sessionManager.currentSession()?.alive).toBe(true)
    await changeWatcher.refresh([])
    expect(changeWatcher.snapshot()).toEqual({ repo: true, files: [] })
  })

  it.each(['../x', 'a/b', '.hidden', '', '   ', 'x'.repeat(65), '..', 'a\\b', 'naïve'])('refuses %j with the rule in words, creating nothing', async (name) => {
    expect(await createProject(name)).toEqual({ error: NAME_RULE })
    expect(readdirSync(root)).toEqual([])
    expect(existsSync(join(root, '..', 'x'))).toBe(false)
  })

  it('accepts a 64-character name', async () => {
    expect(await createProject('a'.repeat(64))).toEqual({ path: join(root, 'a'.repeat(64)) })
  })

  it('refuses to create while Claude waits on a card, and creates nothing', async () => {
    mkdirSync(join(root, 'busy'))
    expect(await sessionManager.openProject(join(root, 'busy'))).toBeNull()
    const s = sessionManager.currentSession()!
    s.prompt('write hello.txt')
    await until(() => s.cards.length > 0)
    expect(await sessionManager.createAndOpenProject('demo')).toBe('Claude is still working in busy. Answer it or wait, then switch.')
    expect(existsSync(join(root, 'demo'))).toBe(false)
    expect(sessionManager.currentSession()).toBe(s)
  })

  it('refuses a name that exists and changes nothing', async () => {
    mkdirSync(join(root, 'demo'))
    writeFileSync(join(root, 'demo', 'keep.txt'), 'x')
    expect(await createProject('demo')).toEqual({ error: 'A project named demo already exists' })
    expect(readdirSync(join(root, 'demo'))).toEqual(['keep.txt'])
  })
})

describe('ensureGit on open (E02-REQ-12)', () => {
  it('sets up git in a plain folder with files, stages them once, no commit, and says so', async () => {
    const dir = join(root, 'plain')
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'a.txt'), 'a\n')
    writeFileSync(join(dir, 'src', 'b.ts'), 'b\n')
    expect(await sessionManager.openProject(dir)).toBeNull()
    expect(readdirSync(dir).sort()).toEqual(['.git', 'a.txt', 'src'])
    expect(git(dir, 'remote').stdout).toBe('')
    expect(git(dir, 'rev-parse', '--verify', '-q', 'HEAD').status).not.toBe(0)
    expect(git(dir, 'ls-files').stdout.split('\n').filter(Boolean).sort()).toEqual(['a.txt', 'src/b.ts'])
    const hello = got.findIndex(m => m.t === 'hello')
    const notice = got.findIndex(m => m.t === 'notice')
    expect(got[notice]).toEqual({ t: 'notice', text: 'Set up git in plain (no remote)' })
    expect(notice).toBeGreaterThan(hello)
    await changeWatcher.refresh([])
    expect(changeWatcher.snapshot()).toEqual({ repo: true, files: [] })
  })

  it('reports git\'s reason when git init fails, and the folder stays without git', async () => {
    const dir = join(root, 'nogit')
    mkdirSync(dir)
    const path = process.env.PATH
    process.env.PATH = tmp('omnod-empty-path-')
    try {
      const r = await ensureGit(dir, root)
      expect(r?.ok).toBe(false)
      expect(r?.notice).toMatch(/^Git could not be set up in nogit: /)
    } finally {
      process.env.PATH = path
    }
    expect(existsSync(join(dir, '.git'))).toBe(false)
  })

  it('never initialises when git fails for another reason than "not a git repository" (safe.directory)', async () => {
    const dir = join(root, 'owned')
    mkdirSync(dir)
    const path = fakeGit(`if [ "$1" = rev-parse ]; then echo "fatal: detected dubious ownership in repository at '/x'" >&2; exit 128; fi`)
    const r = await withPath(path, () => ensureGit(dir, root))
    expect(r).toEqual({ ok: false, notice: "Git could not be set up in owned: detected dubious ownership in repository at '/x'" })
    expect(existsSync(join(dir, '.git'))).toBe(false)
  })

  it('removes a left-behind index lock when staging fails', async () => {
    const dir = join(root, 'locked')
    mkdirSync(dir)
    writeFileSync(join(dir, 'a.txt'), 'a')
    const path = fakeGit(`if [ "$1" = add ]; then : > .git/index.lock; echo "fatal: killed" >&2; exit 1; fi`)
    const r = await withPath(path, () => ensureGit(dir, root))
    expect(r).toEqual({ ok: false, notice: 'Set up git in locked (no remote), but staging its files failed: killed' })
    expect(existsSync(join(dir, '.git'))).toBe(true)
    expect(existsSync(join(dir, '.git', 'index.lock'))).toBe(false)
  })

  it('leaves a subfolder of a repository alone: no init, no notice', async () => {
    const repo = join(root, 'repo')
    mkdirSync(join(repo, 'sub'), { recursive: true })
    git(repo, 'init', '-q')
    writeFileSync(join(repo, 'sub', 'x.txt'), 'x')
    expect(await ensureGit(join(repo, 'sub'), root)).toBeNull()
    expect(await sessionManager.openProject(join(repo, 'sub'))).toBeNull()
    expect(existsSync(join(repo, 'sub', '.git'))).toBe(false)
    expect(git(repo, 'ls-files').stdout).toBe('') // nothing staged in the outer repo
    expect(got.some(m => m.t === 'notice')).toBe(false)
  })

  it('never sets up the home folder or the projects root', async () => {
    const home = tmp('omnod-home-')
    writeFileSync(join(home, 'f.txt'), 'x')
    process.env.HOME = home
    expect(await ensureGit(home, root)).toBeNull()
    expect(await sessionManager.openProject(home)).toBeNull()
    expect(existsSync(join(home, '.git'))).toBe(false)

    writeFileSync(join(root, 'f.txt'), 'x')
    expect(await ensureGit(root, root)).toBeNull()
    expect(await sessionManager.openProject(root)).toBeNull()
    expect(existsSync(join(root, '.git'))).toBe(false)

    process.env.OMNOD_PROJECTS = home // the root is ~
    expect(projectsRoot()).toBe(home)
    expect(await ensureGit(home)).toBeNull()
    expect(existsSync(join(home, '.git'))).toBe(false)
    expect(got.some(m => m.t === 'notice')).toBe(false)
  })
})
