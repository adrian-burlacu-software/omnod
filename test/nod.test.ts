// Nod (E02-REQ-05..10, INV-3, INV-4) against temp git repos: every row of the story's matrix.
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readDiff } from '../server/utils/changes'
import { applyChunk, chunksOf, clearUndos, nodFile, parseNod, STALE_TEXT, undoReject, type NodRequest } from '../server/utils/nod'

const hasGit = spawnSync('git', ['--version']).status === 0
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout
}

const lines = (n: number, f = (i: number) => `line ${i}`) => Array.from({ length: n }, (_, i) => f(i + 1) + '\n').join('')
/** 50 lines; the edit changes line 3 and line 40 (two changes far apart). */
const BASE = lines(50)
const EDITED = lines(50, i => (i === 3 ? 'THREE' : i === 40 ? 'FORTY' : `line ${i}`))

function repo(files: Record<string, string> = { 'a.ts': BASE }) {
  const root = mkdtempSync(join(tmpdir(), 'omnod-nod-'))
  git(root, 'init', '-q')
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(join(root, p, '..'), { recursive: true })
    writeFileSync(join(root, p), t)
  }
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'init')
  return root
}

const read = (root: string, p: string) => readFileSync(join(root, p), 'utf8')
const staged = (root: string, p: string) => git(root, 'show', `:0:${p}`)
const unstagedDiff = (root: string, p: string) => git(root, 'diff', '--', p)

/** A nod as the phone sends it: with the hashes of the diff it was shown. */
async function nodAs(root: string, path: string, o: Partial<NodRequest> & Pick<NodRequest, 'scope' | 'verdict'>, prefix = '') {
  const d = await readDiff(root, prefix, path, 'modified')
  return nodFile(root, prefix, { path, stagedHash: d.stagedHash!, workingHash: d.workingHash!, ...o })
}

afterEach(() => clearUndos())

describe.runIf(hasGit)('whole-file nods', () => {
  it('accepts a modified file: nothing unstaged is left (E02-REQ-05)', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), EDITED)
    expect(await nodAs(root, 'a.ts', { scope: 'file', verdict: 'accept' })).toEqual({ ok: true })
    expect(unstagedDiff(root, 'a.ts')).toBe('')
    expect(staged(root, 'a.ts')).toBe(EDITED)
    expect(git(root, 'status', '--porcelain')).toBe('M  a.ts\n')
  })

  it('accepts a deletion and a new file (E02-REQ-05)', async () => {
    const root = repo({ 'a.ts': BASE, 'gone.ts': 'bye\n' })
    rmSync(join(root, 'gone.ts'))
    writeFileSync(join(root, 'b.ts'), 'new\n')
    expect((await nodAs(root, 'gone.ts', { scope: 'file', verdict: 'accept' })).ok).toBe(true)
    expect((await nodAs(root, 'b.ts', { scope: 'file', verdict: 'accept' })).ok).toBe(true)
    expect(git(root, 'status', '--porcelain').split('\n').sort().filter(Boolean)).toEqual(['A  b.ts', 'D  gone.ts'])
  })

  it('rejects a modified file: the working file equals the staged copy (E02-REQ-06)', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), 'staged\n')
    git(root, 'add', 'a.ts')
    writeFileSync(join(root, 'a.ts'), 'staged\nand more\n')
    const r = await nodAs(root, 'a.ts', { scope: 'file', verdict: 'reject' })
    expect(r).toMatchObject({ ok: true, undo: { what: 'a.ts' } })
    expect(read(root, 'a.ts')).toBe('staged\n')
    // Never touches HEAD or the index.
    expect(staged(root, 'a.ts')).toBe('staged\n')
    expect(git(root, 'log', '--oneline').trim().split('\n')).toHaveLength(1)
  })

  it('rejects a new file: it is gone from disk (INV-3)', async () => {
    const root = repo()
    writeFileSync(join(root, 'b.ts'), 'new\n')
    expect((await nodAs(root, 'b.ts', { scope: 'file', verdict: 'reject' })).ok).toBe(true)
    expect(existsSync(join(root, 'b.ts'))).toBe(false)
  })

  it('rejects a deletion: the file is back from the staged copy (E02-REQ-06)', async () => {
    const root = repo()
    rmSync(join(root, 'a.ts'))
    expect((await nodAs(root, 'a.ts', { scope: 'file', verdict: 'reject' })).ok).toBe(true)
    expect(read(root, 'a.ts')).toBe(BASE)
  })

  it('nods a deleted file whose folder is gone too', async () => {
    const root = repo({ 'a.ts': BASE, 'dir/sub/x.ts': 'x\n', 'dir/sub/y.ts': 'y\n' })
    rmSync(join(root, 'dir'), { recursive: true })
    // Accept: the deletion is staged.
    expect(await nodAs(root, 'dir/sub/x.ts', { scope: 'file', verdict: 'accept' })).toEqual({ ok: true })
    expect(git(root, 'status', '--porcelain', '--', 'dir/sub/x.ts')).toBe('D  dir/sub/x.ts\n')
    // Reject: the file is back, its folders with it, and Undo deletes it again.
    const r = await nodAs(root, 'dir/sub/y.ts', { scope: 'file', verdict: 'reject' })
    expect(r.ok).toBe(true)
    expect(read(root, 'dir/sub/y.ts')).toBe('y\n')
    expect((await undoReject(root, r.undo!.token)).ok).toBe(true)
    expect(existsSync(join(root, 'dir/sub/y.ts'))).toBe(false)
  })

  it('works in a project inside a repo', async () => {
    const root = repo({ 'app/c.ts': BASE, 'other.ts': 'o\n' })
    const proj = join(root, 'app')
    writeFileSync(join(proj, 'c.ts'), EDITED)
    expect((await nodAs(proj, 'c.ts', { scope: 'change', index: 0, verdict: 'accept' }, 'app/')).ok).toBe(true)
    expect(staged(root, 'app/c.ts')).toBe(lines(50, i => (i === 3 ? 'THREE' : `line ${i}`)))
    expect((await nodAs(proj, 'c.ts', { scope: 'file', verdict: 'accept' }, 'app/')).ok).toBe(true)
    expect(staged(root, 'app/c.ts')).toBe(EDITED)
  })
})

describe.runIf(hasGit)('one-change nods', () => {
  it('finds the same two changes the phone shows', async () => {
    const cs = chunksOf(BASE, EDITED)
    expect(cs).toHaveLength(2)
  })

  it('accepts the first change only: line 40 stays unstaged (E02-REQ-08)', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), EDITED)
    expect(await nodAs(root, 'a.ts', { scope: 'change', index: 0, verdict: 'accept' })).toEqual({ ok: true })
    expect(staged(root, 'a.ts')).toBe(lines(50, i => (i === 3 ? 'THREE' : `line ${i}`)))
    expect(read(root, 'a.ts')).toBe(EDITED)
    const d = unstagedDiff(root, 'a.ts')
    expect(d).toContain('+FORTY')
    expect(d).not.toContain('THREE')
  })

  it('rejects the second change only: line 3 stays (E02-REQ-09, INV-3)', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), EDITED)
    const r = await nodAs(root, 'a.ts', { scope: 'change', index: 1, verdict: 'reject' })
    expect(r).toMatchObject({ ok: true, undo: { what: 'change 2 in a.ts' } })
    expect(read(root, 'a.ts')).toBe(lines(50, i => (i === 3 ? 'THREE' : `line ${i}`)))
    expect(staged(root, 'a.ts')).toBe(BASE)
  })

  it('keeps every other byte: CRLF lines, a missing last newline, invalid UTF-8', async () => {
    const a = Buffer.concat([Buffer.from('one\r\ntwo\r\n'), Buffer.from([0xe2, 0x28, 0xa1]), Buffer.from('\r\nthree\r\nfour')])
    const b = Buffer.concat([Buffer.from('ONE\r\ntwo\r\n'), Buffer.from([0xe2, 0x28, 0xa1]), Buffer.from('\r\nthree\r\nFOUR')])
    const t = (x: Buffer) => ({ text: x.toString('utf8'), buf: x })
    const cs = chunksOf(t(a).text, t(b).text)
    expect(cs).toHaveLength(2)
    expect(applyChunk('accept', cs[0]!, t(a), t(b))).toEqual(Buffer.concat([Buffer.from('ONE\r\ntwo\r\n'), Buffer.from([0xe2, 0x28, 0xa1]), Buffer.from('\r\nthree\r\nfour')]))
    expect(applyChunk('reject', cs[1]!, t(a), t(b))).toEqual(Buffer.concat([Buffer.from('ONE\r\ntwo\r\n'), Buffer.from([0xe2, 0x28, 0xa1]), Buffer.from('\r\nthree\r\nfour')]))
    // Lines added at the end of a file without a last newline.
    const c = Buffer.from('x'), e = Buffer.from('x\ny\n')
    const [only] = chunksOf('x', 'x\ny\n')
    expect(applyChunk('accept', only!, t(c), t(e))).toEqual(e)
    expect(applyChunk('reject', only!, t(c), t(e))).toEqual(c)
  })

  it('keeps an executable file\'s mode when accepting one change (INV-4)', async () => {
    const root = repo()
    chmodSync(join(root, 'a.ts'), 0o755)
    git(root, 'add', 'a.ts')
    git(root, 'commit', '-qm', 'exec')
    writeFileSync(join(root, 'a.ts'), EDITED)
    expect((await nodAs(root, 'a.ts', { scope: 'change', index: 0, verdict: 'accept' })).ok).toBe(true)
    expect(git(root, 'ls-files', '-s', 'a.ts')).toMatch(/^100755 /)
    // A rejected change keeps the working file's mode too.
    expect((await nodAs(root, 'a.ts', { scope: 'change', index: 0, verdict: 'reject' })).ok).toBe(true)
    expect(statSync(join(root, 'a.ts')).mode & 0o777).toBe(0o755)
  })

  it('rejecting the change of a new file deletes it, with Undo (INV-3)', async () => {
    const root = repo()
    writeFileSync(join(root, 'b.ts'), 'new\n')
    const r = await nodAs(root, 'b.ts', { scope: 'change', index: 0, verdict: 'reject' })
    expect(r).toMatchObject({ ok: true, undo: { what: 'b.ts' } })
    expect(existsSync(join(root, 'b.ts'))).toBe(false)
    expect((await undoReject(root, r.undo!.token)).ok).toBe(true)
    expect(read(root, 'b.ts')).toBe('new\n')
  })

  it('stages one change through the same filters as git add', async () => {
    const root = repo({ '.gitattributes': 'x.txt text eol=lf\n', 'x.txt': 'a\nb\n' })
    writeFileSync(join(root, 'x.txt'), 'a\r\nb\r\nc\r\n')
    expect((await nodAs(root, 'x.txt', { scope: 'change', index: 0, verdict: 'accept' })).ok).toBe(true)
    expect(staged(root, 'x.txt')).toBe('a\nb\nc\n')
  })

  it('refuses one change of a binary file', async () => {
    const root = repo()
    writeFileSync(join(root, 'bin.dat'), Buffer.from([1, 0, 2]))
    expect(await nodAs(root, 'bin.dat', { scope: 'change', index: 0, verdict: 'accept' })).toMatchObject({ ok: false, message: 'Accept or reject this file as a whole.' })
  })

  it('refuses a change whose ranges are not the server\'s', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), EDITED)
    expect(await nodAs(root, 'a.ts', { scope: 'change', index: 0, chunk: { fromA: 1, toA: 2, fromB: 1, toB: 2 }, verdict: 'reject' })).toMatchObject({ ok: false, stale: true })
    expect(read(root, 'a.ts')).toBe(EDITED)
    // The phone's ranges pick the change even when its index is off.
    const [, second] = chunksOf(BASE, EDITED)
    const r = await nodAs(root, 'a.ts', { scope: 'change', index: 0, chunk: { fromA: second!.fromA, toA: second!.toA, fromB: second!.fromB, toB: second!.toB }, verdict: 'reject' })
    expect(r).toMatchObject({ ok: true, undo: { what: 'change 2 in a.ts' } })
  })
})

describe.runIf(hasGit)('next change (E02-REQ-07)', () => {
  it('leaves the next remaining change at the same place after a nod', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), lines(50, i => (i === 3 ? 'THREE' : i === 20 ? 'TWENTY' : i === 40 ? 'FORTY' : `line ${i}`)))
    expect(chunksOf(BASE, read(root, 'a.ts'))).toHaveLength(3)
    expect((await nodAs(root, 'a.ts', { scope: 'change', index: 1, verdict: 'accept' })).ok).toBe(true)
    const d = await readDiff(root, '', 'a.ts', 'modified')
    const left = chunksOf(d.staged!, d.working!)
    expect(left).toHaveLength(2)
    // Change 2 of what is left is the old change 3.
    expect(d.working!.slice(left[1]!.fromB, left[1]!.toB)).toBe('FORTY\n')
  })
})

describe.runIf(hasGit)('stale nods (E02-REQ-10, INV-4)', () => {
  it('refuses when the working file changed after the diff was shown, and writes nothing', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), EDITED)
    const d = await readDiff(root, '', 'a.ts', 'modified')
    writeFileSync(join(root, 'a.ts'), EDITED + 'agent\n')
    const r = await nodFile(root, '', { path: 'a.ts', scope: 'file', verdict: 'reject', stagedHash: d.stagedHash!, workingHash: d.workingHash! })
    expect(r).toEqual({ ok: false, stale: true, message: STALE_TEXT })
    expect(read(root, 'a.ts')).toBe(EDITED + 'agent\n')
  })

  it('refuses when the staged copy changed', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), EDITED)
    const d = await readDiff(root, '', 'a.ts', 'modified')
    git(root, 'add', 'a.ts')
    const r = await nodFile(root, '', { path: 'a.ts', scope: 'change', index: 0, verdict: 'accept', stagedHash: d.stagedHash!, workingHash: d.workingHash! })
    expect(r).toMatchObject({ ok: false, stale: true })
  })

  it('refuses a mode change the phone did not see', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), EDITED)
    const d = await readDiff(root, '', 'a.ts', 'modified')
    chmodSync(join(root, 'a.ts'), 0o755)
    expect(await nodFile(root, '', { path: 'a.ts', scope: 'file', verdict: 'accept', stagedHash: d.stagedHash!, workingHash: d.workingHash! })).toMatchObject({ stale: true })
  })
})

describe.runIf(hasGit)('undo (INV-3)', () => {
  it('puts back a rejected change exactly', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), EDITED)
    const r = await nodAs(root, 'a.ts', { scope: 'change', index: 0, verdict: 'reject' })
    expect(read(root, 'a.ts')).not.toBe(EDITED)
    expect(await undoReject(root, r.undo!.token)).toMatchObject({ ok: true, path: 'a.ts' })
    expect(read(root, 'a.ts')).toBe(EDITED)
    // Once only.
    expect(await undoReject(root, r.undo!.token)).toMatchObject({ ok: false, message: 'Too late to undo.' })
  })

  it('puts back a rejected new file, and a rejected whole file', async () => {
    const root = repo()
    writeFileSync(join(root, 'b.ts'), Buffer.from([1, 2, 3, 0, 4]))
    chmodSync(join(root, 'b.ts'), 0o700)
    const r = await nodAs(root, 'b.ts', { scope: 'file', verdict: 'reject' })
    expect(existsSync(join(root, 'b.ts'))).toBe(false)
    expect((await undoReject(root, r.undo!.token)).ok).toBe(true)
    expect(readFileSync(join(root, 'b.ts'))).toEqual(Buffer.from([1, 2, 3, 0, 4]))
    expect(statSync(join(root, 'b.ts')).mode & 0o777).toBe(0o700)

    writeFileSync(join(root, 'a.ts'), EDITED)
    const w = await nodAs(root, 'a.ts', { scope: 'file', verdict: 'reject' })
    expect(read(root, 'a.ts')).toBe(BASE)
    expect((await undoReject(root, w.undo!.token)).ok).toBe(true)
    expect(read(root, 'a.ts')).toBe(EDITED)
  })

  it('is refused when the file changed since the reject', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), EDITED)
    const r = await nodAs(root, 'a.ts', { scope: 'change', index: 0, verdict: 'reject' })
    writeFileSync(join(root, 'a.ts'), 'agent wrote\n')
    expect(await undoReject(root, r.undo!.token)).toMatchObject({ ok: false, message: 'a.ts changed since. Nothing was undone.' })
    expect(read(root, 'a.ts')).toBe('agent wrote\n')
  })
})

describe('parseNod', () => {
  it('refuses paths outside the project and malformed nods', () => {
    const ok = { path: 'a.ts', scope: 'file', verdict: 'accept', stagedHash: 's', workingHash: 'w' }
    expect(parseNod(ok)).toMatchObject({ path: 'a.ts' })
    expect(parseNod({ ...ok, path: '../x' })).toBe('That file is outside the project.')
    expect(parseNod({ ...ok, path: '/etc/passwd' })).toBe('That file is outside the project.')
    expect(parseNod({ ...ok, verdict: 'commit' })).toBe('Accept or reject.')
    expect(parseNod({ ...ok, scope: 'change' })).toBe('Pick a change first.')
    expect(parseNod({ ...ok, stagedHash: 1 })).toBe(STALE_TEXT)
  })
})
