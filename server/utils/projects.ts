// The projects root, new projects in it, and git set up by itself in a folder that has none
// (E02-REQ-11/12). Git setup is `git init` and, for a folder that already has files, one
// `git add -A`: never a remote, a commit, or a file outside `.git`.
import { existsSync, mkdirSync, realpathSync, rmdirSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { gitWrite } from './git'

export function expandPath(p: string) {
  if (p === '~') return homedir()
  if (p.startsWith('~/')) return resolve(homedir(), p.slice(2))
  return resolve(p)
}

/** OMNOD_PROJECTS, else ~/code, else ~. */
export function projectsRoot(env: NodeJS.ProcessEnv = process.env): string {
  const candidates = [env.OMNOD_PROJECTS && expandPath(env.OMNOD_PROJECTS), join(homedir(), 'code'), homedir()]
  for (const c of candidates) {
    if (!c) continue
    try {
      if (statSync(c).isDirectory()) return c
    } catch { /* try the next one */ }
  }
  return homedir()
}

/** One folder name directly inside the root: no separators, no `..`, no leading dot. */
export const PROJECT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
export const NAME_RULE = 'Use 1 to 64 letters, digits, dots, dashes or underscores, starting with a letter or digit.'

const real = (p: string) => { try { return realpathSync(p) } catch { return resolve(p) } }

/** git's reason for a failure, on one line. */
function reason(r: { code: number, stderr: string }) {
  const line = r.stderr.split('\n').map(l => l.replace(/^(fatal|error):\s*/, '').trim()).find(Boolean)
  return line || (r.code === -1 ? 'git could not run' : `git exited with ${r.code}`)
}

/**
 * E02-REQ-11: creates `<root>/<name>` (never an existing name) and runs `git init` in it. The
 * caller opens it. On a failed init the empty folder is removed again, so nothing is left.
 */
export async function createProject(rawName: unknown, root = projectsRoot()): Promise<{ path: string } | { error: string }> {
  const name = typeof rawName === 'string' ? rawName.trim() : ''
  if (!PROJECT_NAME.test(name)) return { error: NAME_RULE }
  const dir = join(root, name)
  try {
    mkdirSync(dir)
  } catch (e: any) {
    if (e?.code === 'EEXIST') return { error: `A project named ${name} already exists` }
    return { error: `The folder could not be created: ${e?.code ?? 'unknown error'}.` }
  }
  const r = await gitWrite(dir, ['init', '-q'])
  if (r.code !== 0) {
    try { rmSync(join(dir, '.git'), { recursive: true, force: true }) } catch { /* nothing to remove */ }
    try { rmdirSync(dir) } catch { /* leave it: it is not empty */ }
    return { error: `Git could not be set up in ${name}: ${reason(r)}` }
  }
  return { path: dir }
}

/**
 * E02-REQ-12: a folder outside any git repository gets `git init`, then `git add -A` so its
 * existing files count as reviewed. Never the home folder, the projects root or `/`; never a folder
 * inside a repository or with a `.git` of its own. Returns the notice for the phone, or null when
 * nothing was done.
 */
export async function ensureGit(dir: string, root = projectsRoot()): Promise<{ ok: boolean, notice: string } | null> {
  const here = real(dir)
  if (here === '/' || here === real(homedir()) || here === real(root)) return null
  if (existsSync(join(here, '.git'))) return null
  const name = basename(here)
  // Only git's own "not a git repository" means there is none: any other failure (a timeout,
  // safe.directory's "dubious ownership") may hide a repository, so nothing is initialised.
  const probe = await gitWrite(here, ['rev-parse', '--show-prefix'], { env: { LC_ALL: 'C', LANGUAGE: '' } })
  if (probe.code === 0) return null
  if (!/not a git repository/i.test(probe.stderr)) return { ok: false, notice: `Git could not be set up in ${name}: ${reason(probe)}` }
  const init = await gitWrite(here, ['init', '-q'])
  if (init.code !== 0) return { ok: false, notice: `Git could not be set up in ${name}: ${reason(init)}` }
  const add = await gitWrite(here, ['add', '-A'], { timeoutMs: 60_000 })
  if (add.code !== 0) {
    // A killed `git add` can leave the index lock behind, which would block every later git command here.
    try { rmSync(join(here, '.git', 'index.lock'), { force: true }) } catch { /* nothing to remove */ }
    return { ok: false, notice: `Set up git in ${name} (no remote), but staging its files failed: ${reason(add)}` }
  }
  return { ok: true, notice: `Set up git in ${name} (no remote)` }
}
