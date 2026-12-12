// Git for the open project: no shell, a timeout, a size cap, and the paths git prints kept only
// while they stay inside the project. The readers never write (GIT_OPTIONAL_LOCKS=0 also stops
// `git status` from refreshing the index on its own); `gitWrite` is the one way to write: the nods
// (nod.ts) use it for the index, and change-card snapshots (changes.ts) for loose objects only;
// never a commit, `HEAD`, a branch or a remote.
import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'

export const GIT_MAX_OUTPUT = 8 * 1024 * 1024

/**
 * Runs git with arguments (no shell). Resolves stdout as bytes; null on any failure or timeout;
 * 'too-big' once stdout passes `maxBytes` (the process is stopped then).
 */
export function gitBuffer(cwd: string, args: string[], o: { timeoutMs?: number, maxBytes?: number } = {}): Promise<Buffer | null | 'too-big'> {
  const timeoutMs = o.timeoutMs ?? 10000
  const maxBytes = o.maxBytes ?? GIT_MAX_OUTPUT
  return new Promise((done) => {
    const chunks: Buffer[] = []
    let size = 0
    let finished = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (v: Buffer | null | 'too-big') => { if (!finished) { finished = true; clearTimeout(timer); done(v) } }
    let child
    try {
      child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } })
    } catch {
      return done(null)
    }
    timer = setTimeout(() => { child.kill('SIGTERM'); finish(null) }, timeoutMs)
    child.stdout.on('data', (d: Buffer) => {
      size += d.length
      if (size > maxBytes) { child.kill('SIGTERM'); finish('too-big'); return }
      chunks.push(d)
    })
    child.on('error', () => finish(null))
    child.on('close', code => finish(code === 0 ? Buffer.concat(chunks) : null))
  })
}

/** Runs git with arguments (no shell); resolves stdout as text, or null on any failure. */
export async function git(cwd: string, args: string[], timeoutMs = 10000): Promise<string | null> {
  const out = await gitBuffer(cwd, args, { timeoutMs })
  return out === null || out === 'too-big' ? null : out.toString('utf8')
}

/**
 * Runs git with arguments (no shell), writing `input` to its stdin: for the nods' index writes
 * (`hash-object -w --stdin`, `update-index`, `add`, `restore`). Resolves the exit code, stdout and
 * the start of stderr; code -1 when git could not run or timed out.
 */
export function gitWrite(cwd: string, args: string[], o: { input?: Buffer | string, timeoutMs?: number, env?: NodeJS.ProcessEnv } = {}): Promise<{ code: number, stdout: string, stderr: string }> {
  const timeoutMs = o.timeoutMs ?? 15000
  return new Promise((done) => {
    const out: Buffer[] = []
    let err = ''
    let finished = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (code: number) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      done({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: err })
    }
    let child
    try {
      child = spawn('git', args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...o.env } })
    } catch {
      return finish(-1)
    }
    timer = setTimeout(() => { child.kill('SIGTERM'); finish(-1) }, timeoutMs)
    child.stdout.on('data', (d: Buffer) => { out.push(d) })
    child.stderr.on('data', (d: Buffer) => { if (err.length < 4000) err += d.toString('utf8') })
    child.stdin.on('error', () => { /* git closed stdin early; its exit code tells */ })
    child.on('error', () => finish(-1))
    child.on('close', code => finish(code ?? -1))
    child.stdin.end(o.input ?? '')
  })
}

/** Splits git's `-z` output into its NUL-separated fields. */
export const splitNul = (s: string) => s.split('\0').filter(Boolean)

/** Why a path is refused: it leaves the open project (by `..`, or a link pointing out). */
export const OUTSIDE = 'Outside the project'

/** A relative path (as git prints it, or as the phone sends it) that stays inside the project: no `..`, not absolute. */
export const pathInside = (p: string) => !!p && !isAbsolute(p) && !p.includes('\0') && !p.split(/[\\/]/).includes('..')

/** One file's entry in git's index. `conflict`: it has unmerged stages. */
export interface IndexEntry { mode: string, oid: string, conflict?: true }

/**
 * The index entry of a project-relative path (literal, never a pattern): null when the file is not
 * in the index, undefined when git failed.
 */
export async function indexEntry(root: string, rel: string): Promise<IndexEntry | null | undefined> {
  if (!pathInside(rel)) return undefined
  const out = await git(root, ['--literal-pathspecs', 'ls-files', '-s', '-z', '--', rel])
  if (out === null) return undefined
  let found: IndexEntry | null = null
  for (const rec of splitNul(out)) {
    const m = /^(\d+) ([0-9a-f]+) (\d)\t(.*)$/s.exec(rec)
    if (!m || m[4] !== rel) continue
    if (m[3] !== '0') return { mode: m[1]!, oid: m[2]!, conflict: true }
    found = { mode: m[1]!, oid: m[2]! }
  }
  return found
}

/** The project's path inside its repository (`src/` or ''), or null when it is not in a git repo. */
export async function gitPrefix(root: string): Promise<string | null> {
  const out = await git(root, ['rev-parse', '--show-prefix'])
  return out === null ? null : out.trim()
}

/**
 * A change card's moment (E02-REQ-13): the git objects of the staged and the working text the
 * card counted. No `staged`: the file was new (empty text); no `working`: it was deleted.
 */
export interface ChangeSnapshot { staged?: string, working?: string }

/** A git object id as Omnod accepts one: 40 (SHA-1) or 64 (SHA-256) lowercase hex characters. */
export const isOid = (v: unknown): v is string => typeof v === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(v)

/** A snapshot from the wire or a saved transcript, vetted: null unless it holds at least one good id. */
export function vetSnapshot(v: unknown): ChangeSnapshot | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if ((o.staged !== undefined && !isOid(o.staged)) || (o.working !== undefined && !isOid(o.working))) return null
  const out: ChangeSnapshot = {}
  if (isOid(o.staged)) out.staged = o.staged
  if (isOid(o.working)) out.working = o.working
  return out.staged || out.working ? out : null
}
