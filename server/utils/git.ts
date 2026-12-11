// Read-only git for the open project: no shell, a timeout, a size cap, and the paths git prints
// kept only while they stay inside the project. Never a command that writes (GIT_OPTIONAL_LOCKS=0
// also stops `git status` from refreshing the index on its own).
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

/** Splits git's `-z` output into its NUL-separated fields. */
export const splitNul = (s: string) => s.split('\0').filter(Boolean)

/** A relative path (as git prints it, or as the phone sends it) that stays inside the project: no `..`, not absolute. */
export const pathInside = (p: string) => !!p && !isAbsolute(p) && !p.includes('\0') && !p.split(/[\\/]/).includes('..')

/** The project's path inside its repository (`src/` or ''), or null when it is not in a git repo. */
export async function gitPrefix(root: string): Promise<string | null> {
  const out = await git(root, ['rev-parse', '--show-prefix'])
  return out === null ? null : out.trim()
}
