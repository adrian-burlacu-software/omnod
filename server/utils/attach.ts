// Project files for the `@` picker, and the safe read of one attachment (E01-REQ-10).
// Only regular text files whose realpath is inside the open project's realpath; nothing else.
import { spawn } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

export const MAX_FILES = 5000
export const MAX_ATTACHMENT_BYTES = 256 * 1024
export const MAX_ATTACHMENTS = 10
const SKIP_DIRS = new Set(['.git', 'node_modules'])

/** Runs git with arguments (no shell); resolves stdout, or null on any failure. */
function git(cwd: string, args: string[], timeoutMs = 10000): Promise<string | null> {
  return new Promise((done) => {
    let out = ''
    let finished = false
    const finish = (v: string | null) => { if (!finished) { finished = true; clearTimeout(timer); done(v) } }
    let child
    try {
      child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      return done(null)
    }
    const timer = setTimeout(() => { child.kill('SIGTERM'); finish(null) }, timeoutMs)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (d: string) => {
      out += d
      if (out.length > 8 * 1024 * 1024) { child.kill('SIGTERM'); finish(null) }
    })
    child.on('error', () => finish(null))
    child.on('close', code => finish(code === 0 ? out : null))
  })
}

const splitZ = (s: string) => s.split('\0').filter(Boolean)

/** A path git printed, kept only if it stays inside the project (no `..`, not absolute). */
const inside = (p: string) => !!p && !isAbsolute(p) && !p.split(/[\\/]/).includes('..')

/**
 * The project's git-changed files (modified, added, untracked), relative to `root`, in git's order.
 * Null outside a git repo. Paths come from `git status --porcelain -z`.
 */
export async function changedFiles(root: string): Promise<string[] | null> {
  const prefix = await git(root, ['rev-parse', '--show-prefix'])
  if (prefix === null) return null
  const out = await git(root, ['status', '--porcelain', '-z', '--untracked-files=all', '--', '.'])
  if (out === null) return null
  const pre = prefix.trim()
  const entries = splitZ(out)
  const files: string[] = []
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!
    const x = e[0], y = e[1]
    let p = e.slice(3)
    // A rename or copy is followed by its old path, which is skipped.
    if (x === 'R' || x === 'C') i++
    if (x === 'D' || y === 'D') continue
    // Porcelain paths are relative to the repo root; make them relative to the project.
    if (pre) {
      if (!p.startsWith(pre)) continue
      p = p.slice(pre.length)
    }
    if (p.endsWith('/') || !inside(p)) continue
    files.push(p)
  }
  return files
}

async function walk(root: string, limit: number): Promise<string[]> {
  const out: string[] = []
  const queue = ['']
  while (queue.length && out.length < limit) {
    const dir = queue.shift()!
    let entries
    try {
      entries = await fsp.readdir(join(root, dir), { withFileTypes: true })
    } catch {
      continue
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const d of entries) {
      const rel = dir ? `${dir}/${d.name}` : d.name
      if (d.isDirectory()) {
        if (!SKIP_DIRS.has(d.name) && !d.name.startsWith('.')) queue.push(rel)
      } else if (d.isFile()) {
        out.push(rel)
        if (out.length >= limit) break
      }
    }
  }
  return out
}

/** Keeps only paths that are still regular files (lstat: deleted files, submodule folders and links drop out). */
async function regularFiles(root: string, paths: string[]): Promise<string[]> {
  const keep = await Promise.all(paths.map(async (p) => {
    try { return (await fsp.lstat(join(root, p))).isFile() } catch { return false }
  }))
  return paths.filter((_, i) => keep[i])
}

/**
 * Relative paths for the `@` picker: git-changed files first, then the rest. In a git repo the
 * list is `git ls-files` (tracked plus untracked, not ignored); otherwise a bounded walk that skips
 * `.git`, `node_modules` and dot-folders. At most MAX_FILES entries.
 */
export async function listProjectFiles(root: string, limit = MAX_FILES): Promise<{ files: string[], changed: string[], truncated: boolean }> {
  const changed = await changedFiles(root)
  let all: string[] | null = null
  if (changed !== null) {
    const out = await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])
    if (out !== null) all = [...new Set(splitZ(out))].filter(inside)
  }
  if (all === null) all = await walk(root, limit + 1)
  else all = await regularFiles(root, all)
  // Changed paths too: a git entry may be gone from disk, or be a submodule folder.
  const first = changed ? await regularFiles(root, changed) : []
  const seen = new Set(first)
  const merged = [...first, ...all.filter(p => !seen.has(p))]
  return { files: merged.slice(0, limit), changed: first.filter(p => merged.indexOf(p) < limit), truncated: merged.length > limit }
}

export type AttachResult = { ok: true, path: string, text: string } | { ok: false, error: string }

/** Reads one project file for a prompt: realpath containment, regular file, size cap, text only. */
export async function readAttachment(root: string, rel: unknown): Promise<AttachResult> {
  if (typeof rel !== 'string' || !rel.trim() || rel.length > 4096 || rel.includes('\0')) return { ok: false, error: 'Pick a file from the project.' }
  const name = rel.trim()
  let realRoot: string
  try {
    realRoot = await fsp.realpath(root)
  } catch {
    return { ok: false, error: 'The project folder is gone.' }
  }
  const full = resolve(realRoot, name)
  const shown = relative(realRoot, full)
  const within = (p: string) => p === realRoot || p.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep)
  // A name such as `..env` at the root is a project file; only `..` itself or `../…` leaves.
  if (!shown || shown === '..' || shown.startsWith('..' + sep) || isAbsolute(shown) || !within(full)) return { ok: false, error: `${name} is outside the project.` }
  let real: string
  try {
    real = await fsp.realpath(full)
  } catch {
    return { ok: false, error: `${shown} was not found.` }
  }
  // A symlink that leads out of the project is refused.
  if (!within(real) || real === realRoot) return { ok: false, error: `${shown} is outside the project.` }
  let st
  try {
    st = await fsp.stat(real)
  } catch {
    return { ok: false, error: `${shown} was not found.` }
  }
  if (!st.isFile()) return { ok: false, error: `${shown} is not a file.` }
  if (st.size > MAX_ATTACHMENT_BYTES) return { ok: false, error: `${shown} is too big to attach (over ${MAX_ATTACHMENT_BYTES / 1024} KB).` }
  let buf: Buffer
  try {
    const fh = await fsp.open(real, 'r')
    try {
      // Read at most one byte past the cap, in case the file grew since the stat.
      const b = Buffer.alloc(MAX_ATTACHMENT_BYTES + 1)
      const { bytesRead } = await fh.read(b, 0, b.length, 0)
      buf = b.subarray(0, bytesRead)
    } finally {
      await fh.close()
    }
  } catch {
    return { ok: false, error: `${shown} could not be read.` }
  }
  if (buf.length > MAX_ATTACHMENT_BYTES) return { ok: false, error: `${shown} is too big to attach (over ${MAX_ATTACHMENT_BYTES / 1024} KB).` }
  if (buf.includes(0)) return { ok: false, error: `${shown} is not a text file.` }
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return { ok: false, error: `${shown} is not a text file.` }
  }
  return { ok: true, path: shown.split(sep).join('/'), text }
}

/** Reads every attachment, or returns the first refusal. */
export async function readAttachments(root: string, list: unknown): Promise<{ ok: true, files: { path: string, text: string }[] } | { ok: false, error: string }> {
  if (list === undefined || list === null) return { ok: true, files: [] }
  if (!Array.isArray(list)) return { ok: false, error: 'Attachments must be a list of project files.' }
  const unique = [...new Set(list)]
  if (unique.length > MAX_ATTACHMENTS) return { ok: false, error: `Attach at most ${MAX_ATTACHMENTS} files.` }
  const files: { path: string, text: string }[] = []
  for (const rel of unique) {
    const r = await readAttachment(root, rel)
    if (!r.ok) return r
    files.push({ path: r.path, text: r.text })
  }
  return { ok: true, files }
}
