// Fix by hand (story 3.3, E03-REQ-06..08, INV-4, INV-7): Save against temp folders and git repos,
// every server row of the story's matrix.
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { changeWatcher, MAX_DIFF_BYTES } from '../server/utils/changes'
import { encodeText, eolOf, hashText, NO_FILE, parseSave, saveFile, saveMessage } from '../server/utils/save'
import { readProjectFile } from '../server/utils/tree'

const hasGit = spawnSync('git', ['--version']).status === 0
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout
}
const read = (root: string, p: string) => readFileSync(join(root, p), 'utf8')
const staged = (root: string, p: string) => git(root, 'show', `:0:${p}`)
const lines = (n: number, f = (i: number) => `line ${i}`) => Array.from({ length: n }, (_, i) => f(i + 1) + '\n').join('')

function folder(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'omnod-save-'))
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(join(root, p, '..'), { recursive: true })
    writeFileSync(join(root, p), t)
  }
  return root
}
function repo(files: Record<string, string>) {
  const root = folder(files)
  git(root, 'init', '-q')
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'init')
  return root
}

/** The read the phone got, and a save from it with `edit` applied to the editor's text. */
async function edit(root: string, path: string, change: (t: string) => string, o: { prefix?: string | null } = {}) {
  const r = await readProjectFile(root, path)
  expect(r.hash).toBeTruthy()
  const text = change(r.text!.replace(/\r\n?/g, '\n'))
  return saveFile(root, { path, base: r.hash!, text, eol: r.eol }, o)
}

afterEach(() => { changeWatcher.setRoot(null) })

describe('the line ending and final newline survive (E03-REQ-06)', () => {
  it('eolOf and encodeText', () => {
    expect(eolOf('a\r\nb\r\n')).toBe('crlf')
    expect(eolOf('a\nb\n')).toBe('lf')
    expect(eolOf('one line')).toBe('lf')
    expect(encodeText('a\nb', 'crlf', true).toString()).toBe('a\r\nb\r\n')
    expect(encodeText('a\nb\n', 'lf', false).toString()).toBe('a\nb')
    expect(encodeText('x\n', 'lf', null).toString()).toBe('x\n')
  })

  it('reads carry the hash of the bytes and the line ending; binary has none', async () => {
    const root = folder({ 'a.txt': 'a\r\nb\r\n', 'bin.dat': 'x\0y', 'latin.txt': '' })
    writeFileSync(join(root, 'latin.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]))
    const r = await readProjectFile(root, 'a.txt')
    expect(r).toMatchObject({ text: 'a\r\nb\r\n', eol: 'crlf', hash: hashText(Buffer.from('a\r\nb\r\n')) })
    expect((await readProjectFile(root, 'bin.dat')).hash).toBeUndefined()
    // Bytes that are not UTF-8 would not come back the same: read-only.
    expect((await readProjectFile(root, 'latin.txt')).hash).toBeUndefined()
  })

  it('edit and save: the edit is on disk; mode, LF and final newline unchanged', async () => {
    const root = folder({ 'a.sh': 'one\ntwo\nthree\n' })
    chmodSync(join(root, 'a.sh'), 0o755)
    const r = await edit(root, 'a.sh', t => t.replace('two', 'TWO'))
    expect(r.ok).toBe(true)
    expect(read(root, 'a.sh')).toBe('one\nTWO\nthree\n')
    expect(statSync(join(root, 'a.sh')).mode & 0o777).toBe(0o755)
    expect(r.hash).toBe(hashText(readFileSync(join(root, 'a.sh'))))
    // The final newline deleted by accident comes back; one never there is not added.
    await edit(root, 'a.sh', t => t.replace(/\n$/, ''))
    expect(read(root, 'a.sh')).toBe('one\nTWO\nthree\n')
    writeFileSync(join(root, 'b.txt'), 'no end')
    await edit(root, 'b.txt', t => t + '\n')
    expect(read(root, 'b.txt')).toBe('no end')
  })

  it('a CRLF file stays CRLF throughout', async () => {
    const root = folder({ 'w.txt': 'a\r\nb\r\nc\r\n' })
    expect((await edit(root, 'w.txt', t => t.replace('b', 'B\nnew'))).ok).toBe(true)
    expect(read(root, 'w.txt')).toBe('a\r\nB\r\nnew\r\nc\r\n')
  })

  it('saves through a link inside the project to its real file; the link stays a link', async () => {
    const root = folder({ 'real.txt': 'x\n' })
    symlinkSync('real.txt', join(root, 'link.txt'))
    expect((await edit(root, 'link.txt', () => 'y\n')).ok).toBe(true)
    expect(read(root, 'real.txt')).toBe('y\n')
    expect(spawnSync('test', ['-L', join(root, 'link.txt')]).status).toBe(0)
  })
})

describe('INV-4: a save over a file that changed is refused', () => {
  it('the agent wrote meanwhile: refused, both versions given, the disk keeps the agent\'s', async () => {
    const root = folder({ 'a.ts': 'one\n' })
    const r = await readProjectFile(root, 'a.ts')
    writeFileSync(join(root, 'a.ts'), 'agent\n')
    const s = await saveFile(root, { path: 'a.ts', base: r.hash!, text: 'mine\n' })
    expect(s).toEqual({ ok: false, conflict: { text: 'agent\n', hash: hashText(Buffer.from('agent\n')) } })
    expect(read(root, 'a.ts')).toBe('agent\n')
    // Keep mine: checked against the version shown, so it writes now.
    expect((await saveFile(root, { path: 'a.ts', base: s.conflict!.hash, text: 'mine\n' })).ok).toBe(true)
    expect(read(root, 'a.ts')).toBe('mine\n')
    // A same-size write is caught too (the hash, not size or time).
    writeFileSync(join(root, 'a.ts'), 'MINE\n')
    expect((await saveFile(root, { path: 'a.ts', base: s.conflict!.hash, text: 'x\n' })).ok).toBe(false)
  })

  it('the file was deleted meanwhile: refused as changed; Keep mine writes it back while still gone', async () => {
    const root = folder({ 'a.ts': 'one\n' })
    const r = await readProjectFile(root, 'a.ts')
    rmSync(join(root, 'a.ts'))
    const s = await saveFile(root, { path: 'a.ts', base: r.hash!, text: 'mine\n' })
    expect(s).toMatchObject({ ok: false, deleted: true, conflict: { text: null, hash: NO_FILE } })
    expect((await saveFile(root, { path: 'a.ts', base: NO_FILE, text: 'mine\n', eol: 'crlf' })).ok).toBe(true)
    expect(read(root, 'a.ts')).toBe('mine\r\n')
    // Back again since: Keep mine against "gone" is refused.
    expect((await saveFile(root, { path: 'a.ts', base: NO_FILE, text: 'again\n' })).ok).toBe(false)
  })
})

describe('review fixes', () => {
  it('mixed line endings or a bare CR: read-only (no hash), and a plain save is refused', async () => {
    const root = folder({ 'm.txt': 'a\r\nb\n', 'cr.txt': 'a\rb\n' })
    expect(await readProjectFile(root, 'm.txt')).toMatchObject({ text: 'a\r\nb\n', readonly: 'Mixed line endings: read-only here' })
    expect((await readProjectFile(root, 'm.txt')).hash).toBeUndefined()
    expect((await readProjectFile(root, 'cr.txt')).hash).toBeUndefined()
    expect(await saveFile(root, { path: 'm.txt', base: hashText(Buffer.from('a\r\nb\n')), text: 'x\n' })).toEqual({ ok: false, message: 'This file is read-only here.' })
  })

  it('a too-big or binary disk version: the conflict carries its real hash, and Keep mine checks only that', async () => {
    const root = folder({ 'a.txt': 'one\n' })
    const r = await readProjectFile(root, 'a.txt')
    const big = Buffer.from('x'.repeat(MAX_DIFF_BYTES + 10))
    writeFileSync(join(root, 'a.txt'), big)
    const s = await saveFile(root, { path: 'a.txt', base: r.hash!, text: 'mine\n' })
    expect(s.conflict).toEqual({ text: null, hash: hashText(big) })
    // Without keep (a crafted plain save) it stays read-only; Keep mine writes.
    expect((await saveFile(root, { path: 'a.txt', base: hashText(big), text: 'mine\n' })).ok).toBe(false)
    expect((await saveFile(root, { path: 'a.txt', base: hashText(big), text: 'mine\n', keep: true })).ok).toBe(true)
    expect(read(root, 'a.txt')).toBe('mine\n')
    writeFileSync(join(root, 'a.txt'), 'x\0y')
    const b = await saveFile(root, { path: 'a.txt', base: hashText(Buffer.from('mine\n')), text: 'z\n' })
    expect(b.conflict).toEqual({ text: null, hash: hashText(Buffer.from('x\0y')) })
    expect((await saveFile(root, { path: 'a.txt', base: b.conflict!.hash, text: 'z\n', keep: true })).ok).toBe(true)
    expect(read(root, 'a.txt')).toBe('z\n')
  })

  it('a save of unchanged bytes says changed: false (the agent hears nothing)', async () => {
    const root = folder({ 'a.txt': 'one\n' })
    expect(await edit(root, 'a.txt', t => t)).toEqual({ ok: true, hash: hashText(Buffer.from('one\n')), changed: false })
  })
})

describe('outside, links out and binary files are never written (E03-REQ-06)', () => {
  it('refuses crafted saves', async () => {
    const top = mkdtempSync(join(tmpdir(), 'omnod-save-top-'))
    const root = join(top, 'p')
    mkdirSync(root)
    writeFileSync(join(top, 'secret.txt'), 'secret\n')
    symlinkSync(join(top, 'secret.txt'), join(root, 'out.txt'))
    writeFileSync(join(root, 'bin.dat'), 'x\0y')
    writeFileSync(join(root, 'big.txt'), 'x'.repeat(MAX_DIFF_BYTES + 1))
    const base = hashText(Buffer.from('secret\n'))
    expect(parseSave({ path: '../secret.txt', base, text: 'x' })).toBe('Outside the project')
    expect(await saveFile(root, { path: 'out.txt', base, text: 'x' })).toEqual({ ok: false, message: 'Outside the project' })
    expect(read(top, 'secret.txt')).toBe('secret\n')
    expect(await saveFile(root, { path: 'bin.dat', base: hashText(Buffer.from('x\0y')), text: 'x' })).toEqual({ ok: false, message: 'This file is read-only here.' })
    expect((await saveFile(root, { path: 'big.txt', base: 'x', text: 'x' })).ok).toBe(false)
    expect(readFileSync(join(root, 'bin.dat'), 'latin1')).toBe('x\0y')
    expect(parseSave({ path: 'a', base: 'h', text: 'a\0b' })).toMatch(/not text/)
  })
})

describe.runIf(hasGit)('the user\'s own edit is staged (E03-REQ-07)', () => {
  it('a clean file: disk and index both hold the edit; nothing left in Changes', async () => {
    const root = repo({ 'a.ts': lines(10) })
    const r = await edit(root, 'a.ts', t => t.replace('line 3', 'THREE'), { prefix: '' })
    expect(r).toMatchObject({ ok: true })
    expect(r.yours).toBeUndefined()
    expect(read(root, 'a.ts')).toContain('THREE')
    expect(staged(root, 'a.ts')).toBe(read(root, 'a.ts'))
    expect(git(root, 'diff', '--', 'a.ts')).toBe('')
  })

  it('beside unstaged agent edits: only the user\'s lines are staged; the agent\'s stay in Changes', async () => {
    const root = repo({ 'a.ts': lines(50) })
    writeFileSync(join(root, 'a.ts'), lines(50, i => (i === 40 ? 'AGENT' : `line ${i}`)))
    const r = await edit(root, 'a.ts', t => t.replace('line 3\n', 'USER\n'), { prefix: '' })
    expect(r).toMatchObject({ ok: true })
    expect(r.yours).toBeUndefined()
    expect(staged(root, 'a.ts')).toBe(lines(50, i => (i === 3 ? 'USER' : `line ${i}`)))
    const d = git(root, 'diff', '--', 'a.ts')
    expect(d).toContain('+AGENT')
    expect(d).not.toContain('USER')
  })

  it('overlapping the agent\'s unstaged lines: written, not staged, "yours"', async () => {
    const root = repo({ 'a.ts': lines(10) })
    writeFileSync(join(root, 'a.ts'), lines(10, i => (i === 3 ? 'AGENT' : `line ${i}`)))
    const r = await edit(root, 'a.ts', t => t.replace('AGENT', 'USER'), { prefix: '' })
    expect(r).toMatchObject({ ok: true, yours: true })
    expect(read(root, 'a.ts')).toContain('USER')
    expect(staged(root, 'a.ts')).toBe(lines(10))
  })

  it('an untracked file is not staged ("yours"); one wholly accepted already is', async () => {
    const root = repo({ 'a.ts': 'a\n' })
    writeFileSync(join(root, 'new.ts'), 'n\n')
    expect(await edit(root, 'new.ts', () => 'N\n', { prefix: '' })).toMatchObject({ ok: true, yours: true })
    expect(git(root, 'ls-files', '--', 'new.ts')).toBe('')
    git(root, 'add', 'new.ts')
    expect((await edit(root, 'new.ts', () => 'NN\n', { prefix: '' })).yours).toBeUndefined()
    expect(staged(root, 'new.ts')).toBe('NN\n')
  })

  it('no git: written, nothing staged, no tag', async () => {
    const root = folder({ 'a.ts': 'one\n' })
    const r = await edit(root, 'a.ts', () => 'two\n', { prefix: null })
    expect(r).toEqual({ ok: true, hash: hashText(Buffer.from('two\n')) })
    expect(read(root, 'a.ts')).toBe('two\n')
  })

  it('saveMessage: in Changes within the poll, never as fresh (no chat card); "yours" until it changes again', async () => {
    const root = repo({ 'a.ts': lines(10), 'b.ts': lines(10) })
    writeFileSync(join(root, 'a.ts'), lines(10, i => (i === 3 ? 'AGENT' : `line ${i}`)))
    changeWatcher.setRoot(root)
    await changeWatcher.tick()
    const fresh: string[][] = []
    const onFresh = (p: string[]) => fresh.push(p)
    changeWatcher.on('fresh', onFresh)
    // Overlap: not staged, listed and tagged.
    const ra = await readProjectFile(root, 'a.ts')
    const r = await saveMessage(root, { path: 'a.ts', base: ra.hash, text: ra.text!.replace('AGENT', 'USER') })
    expect(r).toMatchObject({ ok: true, yours: true })
    expect(changeWatcher.snapshot()!.files.find(f => f.path === 'a.ts')).toMatchObject({ yours: true })
    // A clean file: staged, so not listed at all.
    const rb = await readProjectFile(root, 'b.ts')
    expect(await saveMessage(root, { path: 'b.ts', base: rb.hash, text: rb.text!.replace('line 1\n', 'ONE\n') })).toMatchObject({ ok: true })
    expect(changeWatcher.snapshot()!.files.map(f => f.path)).toEqual(['a.ts'])
    await changeWatcher.tick()
    expect(fresh).toEqual([])
    expect(changeWatcher.snapshot()!.files[0]!.yours).toBe(true)
    // The agent writes it again: the tag goes (and that one is fresh).
    writeFileSync(join(root, 'a.ts'), 'agent again\n')
    await changeWatcher.tick()
    expect(changeWatcher.snapshot()!.files[0]!.yours).toBeUndefined()
    expect(fresh).toEqual([['a.ts']])
    changeWatcher.off('fresh', onFresh)
  })
})
