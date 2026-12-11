// Watch the changes (E02-REQ-01..04, INV-7) against temp git repos.
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ChangeWatcher, countLines, MAX_DIFF_BYTES, readDiff, scanChanges } from '../server/utils/changes'
import { restoreItems } from '../server/utils/session'

const hasGit = spawnSync('git', ['--version']).status === 0
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout
}

/** A repo with a.ts (3 lines), .gitignore (node_modules) and one commit. */
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'omnod-changes-'))
  git(root, 'init', '-q')
  writeFileSync(join(root, 'a.ts'), 'one\ntwo\nthree\n')
  writeFileSync(join(root, '.gitignore'), 'node_modules/\n')
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'init')
  return root
}

const byPath = (files: { path: string }[] | null) => Object.fromEntries((files ?? []).map(f => [f.path, f]))

describe('countLines', () => {
  it('counts like numstat', () => {
    expect(countLines('')).toBe(0)
    expect(countLines('a')).toBe(1)
    expect(countLines('a\n')).toBe(1)
    expect(countLines('a\nb')).toBe(2)
  })
})

describe.runIf(hasGit)('scanChanges', () => {
  it('lists edits and new files with their counts (E02-REQ-01)', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), 'one\n2\nthree\nfour\n')
    writeFileSync(join(root, 'b.ts'), 'x\ny\n')
    const files = byPath(await scanChanges(root, ''))
    expect(Object.keys(files).sort()).toEqual(['a.ts', 'b.ts'])
    expect(files['a.ts']).toMatchObject({ status: 'modified', add: 2, del: 1 })
    expect(files['b.ts']).toMatchObject({ status: 'added', add: 2, del: 0 })
  })

  it('leaves out ignored files and fully staged ones, keeps a staged file changed again', async () => {
    const root = repo()
    mkdirSync(join(root, 'node_modules', 'x'), { recursive: true })
    writeFileSync(join(root, 'node_modules', 'x', 'i.js'), 'ignored\n')
    writeFileSync(join(root, 'a.ts'), 'staged\n')
    git(root, 'add', 'a.ts')
    expect(await scanChanges(root, '')).toEqual([])
    appendFileSync(join(root, 'a.ts'), 'more\n')
    expect(byPath(await scanChanges(root, ''))['a.ts']).toMatchObject({ status: 'modified', add: 1, del: 0 })
  })

  it('lists a deleted file and diffs it as every line removed (E02-REQ-03)', async () => {
    const root = repo()
    rmSync(join(root, 'a.ts'))
    expect(byPath(await scanChanges(root, ''))['a.ts']).toMatchObject({ status: 'deleted', add: 0, del: 3 })
    expect(await readDiff(root, '', 'a.ts', 'deleted')).toEqual({ t: 'diff', path: 'a.ts', status: 'deleted', staged: 'one\ntwo\nthree\n', working: null, stagedHash: expect.stringMatching(/^100644:[0-9a-f]{40}$/), workingHash: 'none' })
  })

  it('lists binary and big files without a diff (E02-REQ-04)', async () => {
    const root = repo()
    writeFileSync(join(root, 'bin.dat'), Buffer.from([1, 0, 2]))
    writeFileSync(join(root, 'big.txt'), 'x\n'.repeat(MAX_DIFF_BYTES))
    const files = byPath(await scanChanges(root, ''))
    expect(files['bin.dat']).toMatchObject({ status: 'added', binary: true })
    expect(files['big.txt']).toMatchObject({ status: 'added', binary: true })
    expect(await readDiff(root, '', 'big.txt', 'added')).toMatchObject({ binary: true, staged: null, working: null })
    // A tracked binary: numstat reports `-`.
    git(root, 'add', 'bin.dat')
    git(root, 'commit', '-qm', 'bin')
    writeFileSync(join(root, 'bin.dat'), Buffer.from([1, 0, 3]))
    expect(byPath(await scanChanges(root, ''))['bin.dat']).toMatchObject({ status: 'modified', binary: true })
    expect(await readDiff(root, '', 'bin.dat', 'modified')).toMatchObject({ binary: true })
  })

  it('diffs the staged copy against the working file', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), 'one\n')
    git(root, 'add', 'a.ts')
    writeFileSync(join(root, 'a.ts'), 'one\nnew\n')
    expect(await readDiff(root, '', 'a.ts', 'modified')).toMatchObject({ staged: 'one\n', working: 'one\nnew\n' })
    writeFileSync(join(root, 'n.ts'), 'n\n')
    expect(await readDiff(root, '', 'n.ts', 'added')).toMatchObject({ staged: '', working: 'n\n' })
  })

  it('works in a project inside a repo: paths relative to the project, nothing from outside it', async () => {
    const root = repo()
    mkdirSync(join(root, 'app'))
    writeFileSync(join(root, 'app', 'c.ts'), 'c\n')
    git(root, 'add', '.')
    git(root, 'commit', '-qm', 'app')
    writeFileSync(join(root, 'app', 'c.ts'), 'c\nd\n')
    writeFileSync(join(root, 'a.ts'), 'outside\n')
    const proj = join(root, 'app')
    expect((await scanChanges(proj, 'app/'))!.map(f => f.path)).toEqual(['c.ts'])
    expect(await readDiff(proj, 'app/', 'c.ts', 'modified')).toMatchObject({ staged: 'c\n', working: 'c\nd\n' })
  })

  it('never reads a working file through a link out of the project', async () => {
    const root = repo()
    const outside = mkdtempSync(join(tmpdir(), 'omnod-outside-'))
    writeFileSync(join(outside, 'secret'), 'secret\n')
    symlinkSync(join(outside, 'secret'), join(root, 'link'))
    const d = await readDiff(root, '', 'link', 'added')
    expect(JSON.stringify(d)).not.toContain('secret\\n')
  })

  it('is null outside a git repo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'omnod-nogit-'))
    expect(await scanChanges(dir, '')).toBeNull()
  })
})

function fakeHub() {
  const sent: any[] = []
  const peerMsgs: any[] = []
  return {
    sent, peerMsgs,
    size: 1,
    broadcast: (m: unknown) => { sent.push(m) },
    send: (_p: unknown, m: unknown) => { peerMsgs.push(m) },
  }
}
const peer = { id: 'p1', send: () => {} }

describe.runIf(hasGit)('ChangeWatcher', () => {
  it('sends changes only when the list changed, and marks fresh paths after the baseline (INV-7)', async () => {
    const root = repo()
    writeFileSync(join(root, 'old.ts'), 'already dirty\n')
    const hub = fakeHub()
    const w = new ChangeWatcher(hub, 60_000)
    const fresh: string[][] = []
    w.on('fresh', (p: string[]) => fresh.push(p))
    w.setRoot(root)
    await w.tick()
    expect(hub.sent).toEqual([{ t: 'changes', repo: true, files: [{ path: 'old.ts', status: 'added', add: 1, del: 0 }] }])
    await w.tick()
    expect(hub.sent).toHaveLength(1)
    expect(fresh).toEqual([]) // the first poll is the baseline: no change cards for old edits

    // An outside edit, as from a terminal.
    appendFileSync(join(root, 'a.ts'), 'x\n')
    await w.tick()
    expect(fresh).toEqual([['a.ts']])
    expect(byPath(hub.sent.at(-1).files)['a.ts']).toMatchObject({ status: 'modified', add: 1, del: 0, changing: true })
    await w.tick()
    expect(byPath(hub.sent.at(-1).files)['a.ts'].changing).toBeUndefined()
    expect(w.snapshot()!.files).toHaveLength(2)
    w.stop()
  })

  it('says when the project is not a git repository, and that a clean tree has no changes', async () => {
    const hub = fakeHub()
    const w = new ChangeWatcher(hub, 60_000)
    w.setRoot(mkdtempSync(join(tmpdir(), 'omnod-nogit-')))
    await w.tick()
    expect(hub.sent).toEqual([{ t: 'changes', repo: false, files: [] }])
    w.setRoot(repo())
    await w.tick()
    expect(hub.sent.at(-1)).toEqual({ t: 'changes', repo: true, files: [] })
    w.stop()
  })

  it('after a nod: polls at once, resends the open diff, and makes no change card for Omnod\'s own write', async () => {
    const root = repo()
    const hub = fakeHub()
    const w = new ChangeWatcher(hub, 60_000)
    const fresh: string[][] = []
    w.on('fresh', (p: string[]) => fresh.push(p))
    w.setRoot(root)
    await w.tick()
    await w.subscribe(peer, 'a.ts')
    expect(await w.project()).toEqual({ root, prefix: '' })
    // A stale refusal: nothing changed, the diff is sent again all the same.
    await w.refresh(['a.ts'])
    expect(hub.peerMsgs).toHaveLength(2)
    // A reject wrote the file: it is listed and its diff sent, but it is not "fresh".
    appendFileSync(join(root, 'a.ts'), 'x\n')
    await w.refresh(['a.ts'], { quiet: true })
    expect(fresh).toEqual([])
    expect(w.snapshot()!.files[0]).toMatchObject({ path: 'a.ts', add: 1 })
    expect(w.snapshot()!.files[0]!.changing).toBeUndefined()
    expect(hub.peerMsgs.at(-1)).toMatchObject({ working: 'one\ntwo\nthree\nx\n' })
    // The next outside edit is fresh again.
    appendFileSync(join(root, 'a.ts'), 'y\n')
    await w.tick()
    expect(fresh).toEqual([['a.ts']])
    // Held from before Omnod's write: a poll that lands between the write and the refresh is quiet too.
    w.hold(['a.ts'])
    appendFileSync(join(root, 'a.ts'), 'z\n')
    await w.tick()
    await w.refresh(['a.ts'])
    w.release(['a.ts'])
    expect(fresh).toEqual([['a.ts']])
    w.stop()
  })

  it('sends a subscribed diff now and again when the file changes', async () => {
    const root = repo()
    const hub = fakeHub()
    const w = new ChangeWatcher(hub, 60_000)
    w.setRoot(root)
    await w.tick()
    await w.subscribe(peer, 'a.ts')
    expect(hub.peerMsgs).toEqual([{ t: 'diff', path: 'a.ts', status: 'clean', staged: 'one\ntwo\nthree\n', working: 'one\ntwo\nthree\n', stagedHash: expect.any(String), workingHash: expect.any(String) }])
    await w.tick()
    expect(hub.peerMsgs).toHaveLength(1)
    appendFileSync(join(root, 'a.ts'), 'four\n')
    await w.tick()
    expect(hub.peerMsgs.at(-1)).toMatchObject({ t: 'diff', path: 'a.ts', status: 'modified', working: 'one\ntwo\nthree\nfour\n' })
    const n = hub.peerMsgs.length
    w.unsubscribe('p1')
    appendFileSync(join(root, 'a.ts'), 'five\n')
    await w.tick()
    expect(hub.peerMsgs).toHaveLength(n)
    await w.subscribe(peer, '../etc/passwd')
    expect(hub.peerMsgs.at(-1)).toMatchObject({ t: 'error' })
    w.stop()
  })

  it('answers a diff with a note when there is no project or no git repository, never silence', async () => {
    const hub = fakeHub()
    const w = new ChangeWatcher(hub, 60_000)
    await w.subscribe(peer, 'a.ts')
    expect(hub.peerMsgs.at(-1)).toMatchObject({ t: 'diff', path: 'a.ts', note: 'Pick a project first.' })
    w.setRoot(mkdtempSync(join(tmpdir(), 'omnod-nogit-')))
    await w.subscribe(peer, 'a.ts')
    expect(hub.peerMsgs.at(-1)).toMatchObject({ t: 'diff', path: 'a.ts', note: 'Not a git repository' })
    w.stop()
  })

  it('sends a new subscription once, even when a poll runs during its first read', async () => {
    const root = repo()
    appendFileSync(join(root, 'a.ts'), 'four\n')
    const hub = fakeHub()
    const w = new ChangeWatcher(hub, 60_000)
    w.setRoot(root)
    await w.tick()
    await Promise.all([w.subscribe(peer, 'a.ts'), w.tick(), w.tick()])
    await w.tick()
    expect(hub.peerMsgs.filter(m => m.t === 'diff')).toHaveLength(1)
    w.stop()
  })

  it('keeps a new file listed when it cannot be read, and scans many new files (INV-7)', async () => {
    const root = repo()
    for (let i = 0; i < 40; i++) writeFileSync(join(root, `n${i}.ts`), 'x\n')
    writeFileSync(join(root, 'locked.ts'), 'x\n')
    chmodSync(join(root, 'locked.ts'), 0)
    const files = byPath(await scanChanges(root, ''))
    expect(Object.keys(files)).toHaveLength(41)
    expect(files['locked.ts']).toMatchObject({ status: 'added' })
    expect(files['n39.ts']).toMatchObject({ add: 1 })
  })

  it('polls only while a phone is connected and a project is open', () => {
    const hub = fakeHub()
    const w = new ChangeWatcher(hub, 60_000)
    w.sync()
    expect(w.watching).toBe(false)
    w.setRoot(repo())
    expect(w.watching).toBe(true)
    hub.size = 0
    w.sync()
    expect(w.watching).toBe(false)
    hub.size = 1
    w.sync()
    expect(w.watching).toBe(true)
    w.setRoot(null)
    expect(w.watching).toBe(false)
  })
})

describe('change cards in a saved transcript', () => {
  it('restores a change item, and drops one whose path leaves the project', () => {
    const items = restoreItems([{ k: 'change', path: 'src/a.ts' }, { k: 'change', path: '../x' }, { k: 'change' }])
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ k: 'change', path: 'src/a.ts' })
  })

  it('keeps frozen counts, never a live flag', () => {
    const items = restoreItems([
      { k: 'change', path: 'a.ts', add: 4, del: 1 },
      { k: 'change', path: 'b.bin', add: 0, del: 0, binary: true },
      { k: 'change', path: 'c.ts', live: true },
      { k: 'change', path: 'd.ts', add: -1, del: 'x' },
    ])
    expect(items.map(({ id, ...i }) => i)).toEqual([
      { k: 'change', path: 'a.ts', add: 4, del: 1 },
      { k: 'change', path: 'b.bin', add: 0, del: 0, binary: true },
      { k: 'change', path: 'c.ts' },
      { k: 'change', path: 'd.ts' },
    ])
  })
})

describe('tree order (the user, 2026-12-11)', () => {
  it('lists folders before files at each level, then by name', async () => {
    const { treeOrder } = await import('../server/utils/changes')
    const paths = ['README.md', 'app/z.vue', 'server/utils/b.ts', 'app/components/A.vue', 'Zeta.md', 'server/a.ts', 'app/b.ts']
    expect([...paths].sort(treeOrder)).toEqual(['app/components/A.vue', 'app/b.ts', 'app/z.vue', 'server/utils/b.ts', 'server/a.ts', 'README.md', 'Zeta.md'])
  })
})
