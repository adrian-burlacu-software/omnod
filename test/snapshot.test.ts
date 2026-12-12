// Change at that moment (story 2.4, E02-REQ-13, INV-7) against temp git repos: a change card keeps
// the git objects of the moment its counts froze, and tapping it shows that diff even after commit.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ChangeWatcher, type StableFile, GONE_VERSION, MAX_DIFF_BYTES, readThenDiff, sameAsNow, snapshotChange, snapshotChanges } from '../server/utils/changes'
import { vetSnapshot } from '../server/utils/git'
import { ClaudeSession, restoreItems, type Item, type Wire } from '../server/utils/session'

const FAKE = new URL('./fake-claude.mjs', import.meta.url).pathname
const hasGit = spawnSync('git', ['--version']).status === 0
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout
}

/** A repo with a.ts (3 lines) and one commit. */
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'omnod-snap-'))
  git(root, 'init', '-q')
  writeFileSync(join(root, 'a.ts'), 'one\ntwo\nthree\n')
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'init')
  return root
}

const until = async (cond: () => boolean, ms = 8000) => {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise(r => setTimeout(r, 10))
  }
}

const live: { stop: () => void }[] = []
afterEach(() => { for (const x of live.splice(0)) x.stop() })

/** A watcher on `root` (polled by hand) and a session wired to it as sessions.ts wires one. */
async function setup(root: string) {
  const w = new ChangeWatcher({ size: 1, broadcast: () => {}, send: () => {} }, 1e9)
  live.push(w)
  w.setRoot(root)
  await w.tick()
  const s = new ClaudeSession({ cwd: root, bin: FAKE })
  s.settle = () => w.refresh([])
  s.countsFor = (p) => {
    const f = w.snapshot()?.files.find(x => x.path === p)
    return f ? { add: f.add, del: f.del, ...(f.binary ? { binary: true } : {}), ...(f.status === 'added' ? { added: true } : {}) } : null
  }
  s.snapshotFor = cards => w.snapshotsOf(cards)
  // As sessions.ts wires it; the promises let a test wait for live snapshots.
  const stable: Promise<void>[] = []
  w.on('stable', (files: StableFile[]) => {
    stable.push(s.seeStable(files.map(f => ({ path: f.path, sig: f.sig, add: f.add, del: f.del, ...(f.binary ? { binary: true } : {}), ...(f.status === 'added' ? { added: true } : {}) }))))
  })
  const wire: Wire[] = []
  s.on('wire', (x: Wire) => wire.push(x))
  live.push(s)
  s.start()
  return { s, w, wire, settled: () => Promise.all(stable) }
}

type Change = Extract<Item, { k: 'change' }>
const card = (s: ClaudeSession, path: string) => s.items.find((i): i is Change => i.k === 'change' && i.path === path)!

/** A turn that changes files: the cards appear while it runs, freeze when it ends (a deny ends it). */
async function turn(s: ClaudeSession, w: ChangeWatcher, edit: () => void) {
  s.prompt('waitstop')
  await until(() => s.cards.length === 1)
  edit()
  await w.tick()
  for (const f of w.snapshot()!.files) s.noteChange(f.path, { add: f.add, del: f.del })
  s.answerPermission(s.cards[0]!.id, false)
  await until(() => !s.busy && s.items.every(i => i.k !== 'change' || !i.live))
  // The ids follow the freeze in a second update.
  await until(() => s.items.every(i => i.k !== 'change' || i.binary || !!i.at))
}

const numstat = (root: string, a: string | undefined, b: string | undefined) => {
  const empty = git(root, 'hash-object', '-t', 'blob', '/dev/null').trim()
  return git(root, 'diff', '--numstat', a ?? empty, b ?? empty).trim().split('\t').slice(0, 2).join(' ')
}
const sha = (b: Buffer) => createHash('sha1').update(b).digest('hex')
const repoState = (root: string) => ({
  index: sha(readFileSync(join(root, '.git', 'index'))),
  refs: git(root, 'for-each-ref'),
  head: readFileSync(join(root, '.git', 'HEAD'), 'utf8'),
})

describe.runIf(hasGit)('change at that moment (story 2.4)', () => {
  it('after commit: the card shows the diff its counts describe (E02-REQ-13), and the repo is untouched (INV-7)', async () => {
    const root = repo()
    const { s, w, wire } = await setup(root)
    const before = repoState(root)
    const objects = () => git(root, 'count-objects').trim()
    const objectsBefore = objects()
    await turn(s, w, () => writeFileSync(join(root, 'a.ts'), 'one\n2\nthree\nfour\nfive\n'))
    const c = card(s, 'a.ts')
    expect(c).toMatchObject({ add: 3, del: 1 })
    expect(c.at?.staged).toBe(git(root, 'rev-parse', ':a.ts').trim())
    expect(c.at?.working).toMatch(/^[0-9a-f]{40}$/)
    // The counts freeze first; a second freeze update carries the ids.
    const freezes = wire.filter(x => x.t === 'freeze')
    expect(freezes).toEqual([{ t: 'freeze', id: c.id, add: 3, del: 1 }, { t: 'freeze', id: c.id, add: 3, del: 1, at: c.at }])
    // Repo untouched: the index, the refs and HEAD are as they were; only a new object exists.
    expect(repoState(root)).toEqual(before)
    expect(git(root, 'status', '--porcelain')).toBe(' M a.ts\n')
    expect(objects()).not.toBe(objectsBefore)
    expect(numstat(root, c.at!.staged, c.at!.working)).toBe('3 1')
    // Nothing changed since the moment: the phone is told to open the live diff instead.
    expect(await readThenDiff(root, 'a.ts', c.at)).toMatchObject({ then: true, current: true, staged: 'one\ntwo\nthree\n' })
    const objectsAfter = objects()
    await readThenDiff(root, 'a.ts', c.at)
    expect(objects()).toBe(objectsAfter) // the check writes no object

    git(root, 'commit', '-qam', 'took it')
    const then = await readThenDiff(root, 'a.ts', c.at)
    expect(then).toEqual({ t: 'diff', path: 'a.ts', status: 'modified', staged: 'one\ntwo\nthree\n', working: 'one\n2\nthree\nfour\nfive\n', then: true, at: c.at })
    // Committed since: the index moved, so it is "then" (no `current`).
    expect(then.current).toBeUndefined()
    // No hashes: a then-diff can never be nodded.
    expect(then.stagedHash).toBeUndefined()

    // Later edits: the card still shows its own moment.
    writeFileSync(join(root, 'a.ts'), 'something else\n')
    expect(await readThenDiff(root, 'a.ts', c.at)).toEqual(then)
  })

  it('new file: all of its lines show as added; deleted file: no working id', async () => {
    const root = repo()
    const { s, w } = await setup(root)
    await turn(s, w, () => {
      writeFileSync(join(root, 'b.ts'), 'x\ny\n')
      rmSync(join(root, 'a.ts'))
    })
    const b = card(s, 'b.ts')
    expect(b).toMatchObject({ add: 2, del: 0, added: true })
    expect(b.at).toEqual({ working: expect.stringMatching(/^[0-9a-f]{40}$/) })
    expect(await readThenDiff(root, 'b.ts', b.at)).toMatchObject({ status: 'added', staged: '', working: 'x\ny\n', then: true })
    // Untracked and unchanged since: the same as now; deleted and still gone: the same as now.
    expect((await readThenDiff(root, 'b.ts', b.at)).current).toBe(true)
    const a = card(s, 'a.ts')
    expect(a).toMatchObject({ add: 0, del: 3 })
    expect(a.at).toEqual({ staged: git(root, 'rev-parse', ':a.ts').trim() })
    expect(await readThenDiff(root, 'a.ts', a.at)).toMatchObject({ status: 'deleted', staged: 'one\ntwo\nthree\n', working: null })
    expect((await readThenDiff(root, 'a.ts', a.at)).current).toBe(true)
    // A root that cannot be resolved reads every file as missing: never "deleted now".
    expect(await sameAsNow(join(root, 'no-such-dir'), 'a.ts', a.at!)).toBe(false)
    // The new file edited since, the deleted one back: both "then" again.
    writeFileSync(join(root, 'b.ts'), 'x\ny\nz\n')
    writeFileSync(join(root, 'a.ts'), 'one\n')
    expect((await readThenDiff(root, 'b.ts', b.at)).current).toBeUndefined()
    expect((await readThenDiff(root, 'a.ts', a.at)).current).toBeUndefined()
    rmSync(join(root, 'a.ts'))
    // Nothing was added to the index by the snapshots: b.ts is still untracked.
    expect(git(root, 'status', '--porcelain')).toBe(' D a.ts\n?? b.ts\n')
  })

  it('pruned: a missing object reads "This version is no longer available", not an error', async () => {
    const root = repo()
    const { s, w } = await setup(root)
    await turn(s, w, () => writeFileSync(join(root, 'a.ts'), 'one\nTWO\nthree\n'))
    const at = card(s, 'a.ts').at!
    rmSync(join(root, '.git', 'objects', at.working!.slice(0, 2), at.working!.slice(2)), { force: true })
    expect(await readThenDiff(root, 'a.ts', at)).toEqual({ t: 'diff', path: 'a.ts', status: 'modified', staged: null, working: null, then: true, at, note: GONE_VERSION })
  })

  it('between turns: a hand edit\'s card freezes at once and gets its ids right after', async () => {
    const root = repo()
    const { s, w, wire } = await setup(root)
    await until(() => !s.starting)
    writeFileSync(join(root, 'a.ts'), 'one\ntwo\nthree\nfour\n')
    await w.tick()
    expect(s.busy).toBe(false)
    s.noteChange('a.ts', { add: 1, del: 0 })
    const c = card(s, 'a.ts')
    expect(c.live).toBeUndefined()
    await until(() => !!c.at)
    expect(wire.filter(x => x.t === 'freeze')).toEqual([{ t: 'freeze', id: c.id, add: 1, del: 0, at: c.at }])
    expect(numstat(root, c.at!.staged, c.at!.working)).toBe('1 0')
  })

  it('restore: the ids are saved in the transcript and give the same then-diff after a restart', async () => {
    const root = repo()
    const { s, w } = await setup(root)
    await turn(s, w, () => writeFileSync(join(root, 'a.ts'), 'zero\none\ntwo\nthree\n'))
    const saved = JSON.parse(JSON.stringify(s.ownItems()))
    const restored = restoreItems(saved).find((i): i is Change => i.k === 'change')!
    expect(restored.at).toEqual(card(s, 'a.ts').at)
    expect(await readThenDiff(root, 'a.ts', restored.at)).toEqual(await readThenDiff(root, 'a.ts', card(s, 'a.ts').at))
  })

  it('a card per file per turn: turn 2 editing a.ts again gets its own card, counts and snapshot', async () => {
    const root = repo()
    const { s, w } = await setup(root)
    await turn(s, w, () => writeFileSync(join(root, 'a.ts'), 'one\nTWO\nthree\n'))
    git(root, 'commit', '-qam', 'turn 1')
    await w.tick()
    await turn(s, w, () => writeFileSync(join(root, 'a.ts'), 'one\nTWO\nthree\nfour\nfive\n'))
    const cards = s.items.filter((i): i is Change => i.k === 'change' && i.path === 'a.ts')
    expect(cards).toHaveLength(2)
    expect(cards.map(c => [c.add, c.del])).toEqual([[1, 1], [2, 0]])
    expect(cards[0]!.at).not.toEqual(cards[1]!.at)
    expect(await readThenDiff(root, 'a.ts', cards[0]!.at)).toMatchObject({ staged: 'one\ntwo\nthree\n', working: 'one\nTWO\nthree\n' })
    expect(await readThenDiff(root, 'a.ts', cards[1]!.at)).toMatchObject({ staged: 'one\nTWO\nthree\n', working: 'one\nTWO\nthree\nfour\nfive\n' })
  })

  it('a file committed before its turn ends freezes with its live snapshot: counts and ids agree', async () => {
    const root = repo()
    const { s, w, settled } = await setup(root)
    s.prompt('waitstop')
    await until(() => s.cards.length === 1)
    writeFileSync(join(root, 'a.ts'), 'one\n2\nthree\nfour\n')
    await w.tick()
    s.noteChange('a.ts', { add: 2, del: 1 })
    // One more poll with the file unchanged: it is stable, so the live card is snapshotted.
    await w.tick()
    await settled()
    git(root, 'commit', '-qam', 'committed in the turn')
    s.answerPermission(s.cards[0]!.id, false)
    await until(() => !card(s, 'a.ts').live)
    const c = card(s, 'a.ts')
    expect(c).toMatchObject({ add: 2, del: 1, at: { staged: expect.any(String), working: expect.any(String) } })
    expect(await readThenDiff(root, 'a.ts', c.at)).toMatchObject({ status: 'modified', staged: 'one\ntwo\nthree\n', working: 'one\n2\nthree\nfour\n' })
  })

  it('a live card is snapshotted again only when its file settles at a new signature', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'omnod-live-'))
    const s = new ClaudeSession({ cwd, bin: FAKE })
    live.push(s)
    let calls = 0
    s.snapshotFor = async cards => { calls++; return cards.map(() => ({ working: 'd'.repeat(40) })) }
    s.start()
    s.prompt('waitstop')
    await until(() => s.cards.length === 1)
    s.noteChange('a.ts', { add: 1, del: 0 })
    await s.seeStable([{ path: 'a.ts', sig: 'x', add: 1, del: 0 }])
    await s.seeStable([{ path: 'a.ts', sig: 'x', add: 1, del: 0 }])
    expect(calls).toBe(1)
    await s.seeStable([{ path: 'a.ts', sig: 'y', add: 2, del: 0 }])
    expect(calls).toBe(2)
  })

  it('the freeze never waits on the snapshots', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'omnod-wait-'))
    const s = new ClaudeSession({ cwd, bin: FAKE })
    live.push(s)
    s.settle = async () => {}
    s.countsFor = () => ({ add: 4, del: 1 })
    s.snapshotFor = () => new Promise(() => {})
    s.start()
    s.prompt('waitstop')
    await until(() => s.cards.length === 1)
    s.noteChange('a.ts', { add: 0, del: 0 })
    s.answerPermission(s.cards[0]!.id, false)
    await until(() => !card(s, 'a.ts').live)
    expect(card(s, 'a.ts')).toEqual({ k: 'change', id: card(s, 'a.ts').id, path: 'a.ts', add: 4, del: 1 })
  })

  it('INV-7: no ids when the objects would not show the frozen counts', async () => {
    const root = repo()
    writeFileSync(join(root, 'a.ts'), 'one\nTWO\nthree\nfour\n')
    expect(await snapshotChange(root, 'a.ts', { add: 2, del: 1 })).toMatchObject({ working: expect.any(String) })
    expect(await snapshotChange(root, 'a.ts', { add: 3, del: 1 })).toBeNull()
    writeFileSync(join(root, 'n.ts'), 'x\n')
    expect(await snapshotChange(root, 'n.ts', { add: 1, del: 0, added: true })).toEqual({ working: expect.any(String) })
    expect(await snapshotChange(root, 'n.ts', { add: 2, del: 0, added: true })).toBeNull()
    rmSync(join(root, 'a.ts'))
    expect(await snapshotChange(root, 'a.ts', { add: 0, del: 3 })).toEqual({ staged: expect.any(String) })
    expect(await snapshotChange(root, 'a.ts', { add: 0, del: 2 })).toBeNull()
  })

  it('no snapshot for a path with a clean filter (one check-attr call per freeze)', async () => {
    const root = repo()
    writeFileSync(join(root, '.gitattributes'), '*.big filter=lfs\n')
    writeFileSync(join(root, 'x.big'), 'x\n')
    writeFileSync(join(root, 'y.ts'), 'y\n')
    const objects = () => git(root, 'count-objects').trim()
    const before = objects()
    const [big, ts] = await snapshotChanges(root, [{ path: 'x.big', counts: { add: 1, del: 0, added: true } }, { path: 'y.ts', counts: { add: 1, del: 0, added: true } }])
    expect(big).toBeNull()
    expect(ts).toEqual({ working: expect.any(String) })
    // Only y.ts was written.
    expect(Number(objects().split(' ')[0])).toBe(Number(before.split(' ')[0]) + 1)
  })

  it('old card: a card without ids restores without them (it opens the current diff)', () => {
    const [old] = restoreItems([{ k: 'change', path: 'a.ts', add: 1, del: 0 }])
    expect(old).toEqual({ k: 'change', id: old!.id, path: 'a.ts', add: 1, del: 0 })
  })

  it('vets ids before any git call', async () => {
    const good = 'a'.repeat(40)
    expect(vetSnapshot({ staged: good, working: 'b'.repeat(64) })).toEqual({ staged: good, working: 'b'.repeat(64) })
    expect(vetSnapshot({ working: '--output=/tmp/x' })).toBeNull()
    expect(vetSnapshot({ staged: good, working: 'HEAD' })).toBeNull()
    expect(vetSnapshot({ staged: 'A'.repeat(40) })).toBeNull()
    expect(vetSnapshot({})).toBeNull()
    const [bad, noCounts] = restoreItems([
      { k: 'change', path: 'a.ts', add: 1, del: 0, at: { working: 'HEAD~1' } },
      { k: 'change', path: 'a.ts', at: { working: good } },
    ])
    expect((bad as Change).at).toBeUndefined()
    expect((noCounts as Change).at).toBeUndefined()
    const root = repo()
    expect(await readThenDiff(root, 'a.ts', { working: 'HEAD' })).toMatchObject({ note: GONE_VERSION, then: true })
    expect(await readThenDiff(root, '../a.ts', { working: good })).toMatchObject({ note: 'That file is outside the project.' })
  })

  it('takes no snapshot outside git, of a binary or too-large file, or outside the project', async () => {
    const plain = mkdtempSync(join(tmpdir(), 'omnod-plain-'))
    writeFileSync(join(plain, 'a.ts'), 'x\n')
    expect(await snapshotChange(plain, 'a.ts', { add: 1, del: 0, added: true })).toBeNull()
    expect(await readThenDiff(plain, 'a.ts', { working: 'a'.repeat(40) })).toMatchObject({ note: 'Not a git repository' })

    const root = repo()
    writeFileSync(join(root, 'bin.dat'), Buffer.from([1, 0, 2]))
    writeFileSync(join(root, 'big.txt'), 'x'.repeat(MAX_DIFF_BYTES + 1))
    expect(await snapshotChange(root, 'bin.dat', { add: 0, del: 0, added: true })).toBeNull()
    expect(await snapshotChange(root, 'big.txt', { add: 0, del: 0, added: true })).toBeNull()
    expect(await snapshotChange(root, '../x', { add: 0, del: 0 })).toBeNull()
  })
})
