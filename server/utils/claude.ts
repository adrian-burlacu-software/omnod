// INV-5: find `claude` on PATH, never install it. INV-6: keep only `loggedIn` from auth status.
import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import type { AgentState } from '../../shared/wire'

export type { AgentState }

function isExecutable(p: string): boolean {
  try {
    if (!statSync(p).isFile()) return false
    accessSync(p, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** Path to the `claude` binary, or null. `OMNOD_CLAUDE` overrides (tests). No shell is used. */
export function findClaude(env: NodeJS.ProcessEnv = process.env): string | null {
  const override = env.OMNOD_CLAUDE
  if (override) return isAbsolute(override) && isExecutable(override) ? override : null
  for (const dir of (env.PATH || '').split(delimiter)) {
    if (!dir) continue
    const p = join(dir, 'claude')
    if (isExecutable(p)) return p
  }
  return null
}

/**
 * Runs `claude auth status --json` and returns only `loggedIn`.
 * The rest of the output is never stored, logged or sent anywhere.
 */
export function authStatus(bin: string, timeoutMs = 20000): Promise<{ loggedIn: boolean } | null> {
  return new Promise((resolve) => {
    let out = ''
    let done = false
    const finish = (v: { loggedIn: boolean } | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(v)
    }
    let child
    try {
      child = spawn(bin, ['auth', 'status', '--json'], { stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      return resolve(null)
    }
    const timer = setTimeout(() => { child.kill('SIGTERM'); finish(null) }, timeoutMs)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (d: string) => { if (out.length < 65536) out += d })
    child.on('error', () => finish(null))
    child.on('close', () => {
      let loggedIn: unknown
      try {
        loggedIn = JSON.parse(out)?.loggedIn
      } catch {
        loggedIn = undefined
      }
      out = ''
      finish(typeof loggedIn === 'boolean' ? { loggedIn } : null)
    })
  })
}

/** Signed-in probe used at startup and when a phone connects. */
export async function probeAgent(): Promise<AgentState> {
  const bin = findClaude()
  if (!bin) return 'not-found'
  const s = await authStatus(bin)
  if (!s) return 'unknown'
  return s.loggedIn ? 'ready' : 'signed-out'
}

/** The CLI's own not-signed-in wording, as it appears in a turn's result or a synthetic reply. */
export function looksSignedOut(text: unknown): boolean {
  if (typeof text !== 'string') return false
  return /not logged in|please run \/login|run \/login|invalid api key|oauth token has expired/i.test(text)
}
