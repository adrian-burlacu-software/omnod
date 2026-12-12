// Find in the project's text (story 3.2, E03-REQ-05): one `git grep` per search, read-only.
// The text is searched as typed (a fixed string), or as a regular expression with Pattern on
// (`-E`); never as an option (`-e` carries it). Any case, or exact case with Match case on. git grep honours
// `.gitignore`, skips binary files (`-I`) and `.git`, and works outside a repository with
// `--no-index`. No shell: plain `child_process`. Bounded by hits, bytes and time.
import { spawn } from 'node:child_process'
import { gitPrefix, pathInside } from './git'

/** At most this many matching lines; one more is read to know the list is capped. */
export const MAX_HITS = 300
/** A search that runs longer stops with what it has. */
export const SEARCH_MS = 10_000
/** git's output read at most (a minified file's lines are long). */
export const SEARCH_MAX_BYTES = 32 * 1024 * 1024
/** A matching line is cut to about this many characters around the match. */
export const LINE_CHARS = 200
/** A line longer than this many bytes is read only for its first LONG_KEEP bytes. */
const LONG_LINE = 1024 * 1024
const LONG_KEEP = 64 * 1024
/** Longer text is not searched. */
export const MAX_QUERY = 1000

export interface SearchHit { path: string, line: number, text: string }
/**
 * `capped`: more lines matched than are listed. `stopped`: the search ran out of time or bytes.
 * `invalid`: Pattern was on and git refused the expression ("Not a valid pattern"). `failed`: git
 * stopped with an error and found nothing ("Search failed").
 */
export interface SearchResult { hits: SearchHit[], capped: boolean, stopped: boolean, invalid?: true, failed?: true }

/** git's words for a pattern it cannot read (`fatal: -e option, '(': Unmatched ( or \\(`). */
const BAD_PATTERN = /(?:-e option|command line), '|unmatched|invalid|trailing backslash|regular expression/i
/** The text search's two toggles (story 3.2): both off by default. */
export interface SearchOptions { regex?: boolean, matchCase?: boolean }

/** The part of a long line around `at` (the first match's character index), with `…` where it was cut. */
export function clipLine(text: string, at: number, max = LINE_CHARS): string {
  if (text.length <= max) return text
  const from = Math.max(0, Math.min(at < 0 ? 0 : at - Math.floor(max / 3), text.length - max))
  const to = Math.min(text.length, from + max)
  return (from > 0 ? '…' : '') + text.slice(from, to) + (to < text.length ? '…' : '')
}

/**
 * Searches the project's files for `q` (E03-REQ-05). Empty or space-only text searches nothing.
 * `signal` stops it early (a newer search from the same phone).
 */
export async function searchText(root: string, q: string, o: SearchOptions & { signal?: AbortSignal, timeoutMs?: number, maxHits?: number, maxBytes?: number } = {}): Promise<SearchResult> {
  const none: SearchResult = { hits: [], capped: false, stopped: false }
  if (typeof q !== 'string' || !q.trim() || q.length > MAX_QUERY || q.includes('\0') || /[\r\n]/.test(q)) return none
  const maxHits = o.maxHits ?? MAX_HITS
  const repo = (await gitPrefix(root)) !== null
  if (o.signal?.aborted) return { ...none, stopped: true }
  const args = [
    // The user's own git config must not change the output's shape.
    '-c', 'grep.fullName=false', '-c', 'grep.lineNumber=true', '-c', 'color.grep=never', '-c', 'grep.patternType=basic',
    'grep', ...(repo ? ['--untracked'] : ['--no-index']), '--exclude-standard',
    '-n', '--column', '-I', '-z', '--no-color', o.regex ? '-E' : '-F', ...(o.matchCase ? [] : ['-i']),
    '-e', q, '--', '.',
  ]
  return new Promise((done) => {
    const hits: SearchHit[] = []
    let capped = false
    let stopped = false
    let finished = false
    let stderr = ''
    let buf: Buffer = Buffer.alloc(0)
    let size = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let child: ReturnType<typeof spawn>
    const finish = (code?: number | null) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      o.signal?.removeEventListener('abort', onAbort)
      try { child.kill('SIGTERM') } catch { /* already gone */ }
      // git stopped with an error (not 0 found, not 1 none) and found nothing: with Pattern on and
      // git's words for a bad pattern, the expression was refused; otherwise the search failed.
      if (typeof code === 'number' && code > 1 && !hits.length && !stopped) {
        if (o.regex && BAD_PATTERN.test(stderr)) return done({ hits: [], capped: false, stopped: false, invalid: true })
        return done({ hits: [], capped: false, stopped: false, failed: true })
      }
      done({ hits, capped, stopped })
    }
    const onAbort = () => { stopped = true; finish() }
    try {
      child = spawn('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat' } })
    } catch {
      return done(none)
    }
    timer = setTimeout(() => { stopped = true; finish() }, o.timeoutMs ?? SEARCH_MS)
    o.signal?.addEventListener('abort', onAbort)
    // Records are `path\0line\0column\0text\n` (column: the first match's byte, from 1); a path
    // may hold a newline, so fields are read in order.
    const parse = () => {
      let pos = 0
      while (!finished) {
        const a = buf.indexOf(0, pos)
        if (a < 0) break
        const b = buf.indexOf(0, a + 1)
        if (b < 0) break
        const c = buf.indexOf(0, b + 1)
        if (c < 0) break
        const e = buf.indexOf(10, c + 1)
        if (e < 0) break
        const path = buf.subarray(pos, a).toString('utf8')
        const line = Number(buf.subarray(a + 1, b).toString('latin1'))
        const col = Number(buf.subarray(b + 1, c).toString('latin1'))
        const raw = buf.subarray(c + 1, e)
        const text = raw.toString('utf8').replace(/\r$/, '')
        pos = e + 1
        const rel = path.startsWith('./') ? path.slice(2) : path
        if (!pathInside(rel) || !Number.isInteger(line) || line < 1) continue
        if (hits.length >= maxHits) { capped = true; finish(); return }
        const at = Number.isInteger(col) && col > 0 ? raw.subarray(0, col - 1).toString('utf8').length : 0
        hits.push({ path: rel, line, text: clipLine(text, at) })
      }
      buf = buf.subarray(pos)
    }
    // A very long line (minified code) keeps only its start: the rest is skipped up to its end.
    let skipping = false
    child.stdout!.on('data', (d: Buffer) => {
      if (finished) return
      size += d.length
      if (skipping) {
        const nl = d.indexOf(10)
        if (nl < 0) return
        d = d.subarray(nl)
        skipping = false
      }
      buf = buf.length ? Buffer.concat([buf, d]) : d
      parse()
      if (!finished && buf.length > LONG_LINE) {
        const a = buf.indexOf(0), b = a < 0 ? -1 : buf.indexOf(0, a + 1), c = b < 0 ? -1 : buf.indexOf(0, b + 1)
        if (c >= 0 && buf.indexOf(10, c + 1) < 0) {
          // Keep the part around the first match.
          const col = Number(buf.subarray(b + 1, c).toString('latin1')) || 1
          const start = Math.max(0, col - 1 - LONG_KEEP / 2)
          buf = Buffer.concat([buf.subarray(0, b + 1), Buffer.from(String(col - start)), Buffer.from([0]), buf.subarray(c + 1 + start, c + 1 + start + LONG_KEEP)])
          skipping = true
        }
      }
      if (!finished && size > (o.maxBytes ?? SEARCH_MAX_BYTES)) { stopped = true; finish() }
    })
    child.stderr!.on('data', (d: Buffer) => { if (stderr.length < 4000) stderr += d.toString('utf8') })
    // git could not start (or the folder is gone): failed.
    child.on('error', () => finish(2))
    // Exit 1 is "no match"; 128 a refused pattern; anything else still returns what was read.
    child.on('close', code => finish(code))
  })
}

/** The phone's `search` message: its reply, with the phone's `rid`, text and toggles echoed. */
export async function searchMessage(root: string | null, m: { q?: unknown, rid?: unknown, regex?: unknown, matchCase?: unknown }, signal?: AbortSignal) {
  const q = typeof m.q === 'string' ? m.q : ''
  const rid = typeof m.rid === 'number' ? m.rid : undefined
  const regex = m.regex === true, matchCase = m.matchCase === true
  const r: SearchResult = root ? await searchText(root, q, { signal, regex, matchCase }) : { hits: [], capped: false, stopped: false }
  return { t: 'search' as const, rid, q, regex, matchCase, ...r }
}
