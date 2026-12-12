// Browse and read (story 3.1, E03-REQ-01/02): the tree one folder at a time, and the open file's
// live resend, against temp folders and git repos.
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ChangeWatcher, MAX_DIFF_BYTES, scanChanges } from '../server/utils/changes'
import { FileWatcher, listDir, lsMessage, readProjectFile } from '../server/utils/tree'
import { hashText } from '../server/utils/save'

const hasGit = spawnSync('git', ['--version']).status === 0
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout
}
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0

/** A project with folders, dot-files, node_modules, a .git folder and links in and out. */
function project() {
  const top = mkdtempSync(join(tmpdir(), 'omnod-tree-'))
  const root = join(top, 'proj')
  mkdirSync(join(root, 'server', 'utils'), { recursive: true })
  mkdirSync(join(root, 'node_modules', 'x'), { recursive: true })
  mkdirSync(join(root, '.git'))
  writeFileSync(join(root, '.git', 'HEAD'), 'ref\n')
  writeFileSync(join(root, 'app.vue'), '<template><p>hi</p></template>\n')
  writeFileSync(join(root, 'B.ts'), 'b\n')
  writeFileSync(join(root, 'a10.ts'), 'a10\n')
  writeFileSync(join(root, 'a2.ts'), 'a2\n')
  writeFileSync(join(root, '.env.example'), 'X=1\n')
  writeFileSync(join(root, 'server', 'index.ts'), 'export {}\n')
  writeFileSync(join(root, 'node_modules', 'x', 'i.js'), 'x\n')
  writeFileSync(join(top, 'secret.txt'), 'outside\n')
  symlinkSync(join(top, 'secret.txt'), join(root, 'out.txt'))
  symlinkSync(top, join(root, 'outdir'))
  symlinkSync('server', join(root, 'srv'))
  symlinkSync('app.vue', join(root, 'app-link.vue'))
  return { top, root }
}

describe('listDir (E03-REQ-01)', () => {
  it('lists one level: everything but .git, folders first, then files, by name', async () => {
    const { root } = project()
    const r = await listDir(root, '')
    expect('entries' in r && r.entries).toEqual([
      { name: 'node_modules', kind: 'dir' },
      { name: 'server', kind: 'dir' },
      { name: 'srv', kind: 'dir' },
      { name: '.env.example', kind: 'file' },
      { name: 'a2.ts', kind: 'file' },
      { name: 'a10.ts', kind: 'file' },
      { name: 'app-link.vue', kind: 'file' },
      { name: 'app.vue', kind: 'file' },
      { name: 'B.ts', kind: 'file' },
      { name: 'out.txt', kind: 'link-out' },
      { name: 'outdir', kind: 'link-out' },
    ])
    expect(await listDir(root, 'server/')).toEqual({ entries: [{ name: 'utils', kind: 'dir' }, { name: 'index.ts', kind: 'file' }] })
    expect(await listDir(root, 'server/utils')).toEqual({ entries: [] })
    expect(await listDir(root, 'node_modules/x')).toEqual({ entries: [{ name: 'i.js', kind: 'file' }] })
    // A link to a folder inside lists like the folder.
    expect(await listDir(root, 'srv')).toEqual(await listDir(root, 'server'))
  })

  it('refuses folders outside the project, by path or through a link', async () => {
    const { root } = project()
    expect(await listDir(root, '..')).toEqual({ error: 'Outside the project' })
    expect(await listDir(root, '/etc')).toEqual({ error: 'Outside the project' })
    expect(await listDir(root, 'outdir')).toEqual({ error: 'Outside the project' })
    // Out and back in again is the project itself: the realpath decides.
    expect(await listDir(root, 'outdir/proj')).toEqual(await listDir(root, ''))
  })

  it.skipIf(isRoot)("says when a folder can't be read", async () => {
    const { root } = project()
    expect(await listDir(root, 'nope')).toEqual({ error: "Can't read this folder" })
    expect(await listDir(root, 'app.vue')).toEqual({ error: "Can't read this folder" })
    mkdirSync(join(root, 'locked'))
    chmodSync(join(root, 'locked'), 0)
    try {
      expect(await listDir(root, 'locked')).toEqual({ error: "Can't read this folder" })
    } finally {
      chmodSync(join(root, 'locked'), 0o755)
    }
  })

  it('tags each listing with the project, and needs one', async () => {
    const { root } = project()
    expect(await lsMessage(root, 'server')).toMatchObject({ t: 'ls', dir: 'server', project: root, entries: expect.any(Array) })
    expect(await lsMessage(null, '')).toMatchObject({ t: 'ls', dir: '', error: 'Pick a project first.' })
  })
})

describe('readProjectFile (E03-REQ-02)', () => {
  it('reads text, through a link inside the project', async () => {
    const { root } = project()
    // Story 3.3: with the hash of its bytes (a save's base) and its line ending.
    expect(await readProjectFile(root, 'app.vue')).toEqual({ t: 'read', path: 'app.vue', text: '<template><p>hi</p></template>\n', hash: hashText(Buffer.from('<template><p>hi</p></template>\n')), eol: 'lf' })
    expect(await readProjectFile(root, 'app-link.vue')).toMatchObject({ text: '<template><p>hi</p></template>\n' })
    expect(await readProjectFile(root, 'srv/index.ts')).toMatchObject({ text: 'export {}\n' })
  })

  it('shows binary and big files as binary, the same limit as diffs', async () => {
    const { root } = project()
    writeFileSync(join(root, 'img.png'), Buffer.from([0x89, 0x50, 0, 1, 2]))
    writeFileSync(join(root, 'big.log'), 'x'.repeat(MAX_DIFF_BYTES + 1))
    writeFileSync(join(root, 'edge.log'), 'x'.repeat(MAX_DIFF_BYTES))
    expect(await readProjectFile(root, 'img.png')).toEqual({ t: 'read', path: 'img.png', text: null, binary: true })
    expect(await readProjectFile(root, 'big.log')).toMatchObject({ text: null, binary: true })
    expect((await readProjectFile(root, 'edge.log')).text).toHaveLength(MAX_DIFF_BYTES)
  })

  it('refuses a link out of the project and paths outside it, never reading them', async () => {
    const { root } = project()
    expect(await readProjectFile(root, 'out.txt')).toEqual({ t: 'read', path: 'out.txt', text: null, note: 'Outside the project' })
    expect(await readProjectFile(root, 'outdir/secret.txt')).toMatchObject({ text: null, note: 'Outside the project' })
    expect(await readProjectFile(root, '../secret.txt')).toMatchObject({ text: null, note: 'Outside the project' })
    expect(await readProjectFile(root, '/etc/passwd')).toMatchObject({ text: null, note: 'Outside the project' })
    expect(await readProjectFile(root, 'outdir/no-such-file')).toMatchObject({ text: null, note: 'Outside the project' })
  })

  it('says when the file is gone, a folder, or a link to nothing', async () => {
    const { root } = project()
    expect(await readProjectFile(root, 'gone.ts')).toEqual({ t: 'read', path: 'gone.ts', text: null, deleted: true })
    expect(await readProjectFile(root, 'server')).toMatchObject({ note: 'This is a folder' })
    symlinkSync('nowhere.ts', join(root, 'dangling.ts'))
    expect(await readProjectFile(root, 'dangling.ts')).toMatchObject({ note: 'This link points to nothing' })
  })
})

function fakeSink() {
  const msgs: any[] = []
  return { msgs, size: 1, broadcast: () => {}, send: (_p: unknown, m: unknown) => { msgs.push(m) } }
}
const peer = { id: 'p1', send: () => {} }

describe('FileWatcher', () => {
  it('sends the open file now, again when it changes, and says when it is deleted', async () => {
    const { root } = project()
    const sink = fakeSink()
    const w = new FileWatcher(sink, () => root)
    await w.subscribe(peer, 'app.vue')
    expect(sink.msgs).toEqual([{ t: 'read', path: 'app.vue', text: '<template><p>hi</p></template>\n', hash: hashText(Buffer.from('<template><p>hi</p></template>\n')), eol: 'lf' }])
    await w.refresh(root)
    expect(sink.msgs).toHaveLength(1)
    appendFileSync(join(root, 'app.vue'), '<!-- more -->\n')
    await w.refresh(root)
    expect(sink.msgs.at(-1)).toMatchObject({ path: 'app.vue', text: '<template><p>hi</p></template>\n<!-- more -->\n' })
    rmSync(join(root, 'app.vue'))
    await w.refresh(root)
    expect(sink.msgs.at(-1)).toEqual({ t: 'read', path: 'app.vue', text: null, deleted: true })
    writeFileSync(join(root, 'app.vue'), 'back\n')
    await w.refresh(root)
    expect(sink.msgs.at(-1)).toMatchObject({ text: 'back\n' })
    const n = sink.msgs.length
    w.unsubscribe('p1')
    appendFileSync(join(root, 'app.vue'), 'again\n')
    await w.refresh(root)
    expect(sink.msgs).toHaveLength(n)
  })

  it('answers every subscription, outside or without a project, never with silence', async () => {
    const sink = fakeSink()
    await new FileWatcher(sink, () => null).subscribe(peer, 'a.ts')
    expect(sink.msgs.at(-1)).toMatchObject({ t: 'read', path: 'a.ts', note: 'Pick a project first.' })
    await new FileWatcher(sink, () => '/tmp').subscribe(peer, '../etc/passwd')
    expect(sink.msgs.at(-1)).toMatchObject({ t: 'read', note: 'Outside the project' })
  })

  it.runIf(hasGit)('runs after each poll of the change watcher, git or not (INV-7)', async () => {
    const { root } = project()
    const sink = fakeSink()
    const cw = new ChangeWatcher(sink, 60_000)
    const fw = new FileWatcher(sink, () => cw.openRoot)
    cw.afterPoll = r => fw.refresh(r)
    cw.on('root', () => fw.clear())
    cw.setRoot(root)
    await cw.tick()
    await fw.subscribe(peer, 'B.ts')
    appendFileSync(join(root, 'B.ts'), 'c\n')
    await cw.tick()
    expect(sink.msgs.at(-1)).toMatchObject({ t: 'read', path: 'B.ts', text: 'b\nc\n' })
    // Another project: the old one's file is not resent.
    const n = sink.msgs.length
    cw.setRoot(mkdtempSync(join(tmpdir(), 'omnod-tree-other-')))
    appendFileSync(join(root, 'B.ts'), 'd\n')
    await cw.tick()
    expect(sink.msgs.slice(n).filter(m => m.t === 'read')).toEqual([])
    cw.stop()
  })
})

describe.runIf(hasGit)('too many changes', () => {
  it("lists nothing over git's cap and says so, then a quiet baseline once it fits", async () => {
    const root = mkdtempSync(join(tmpdir(), 'omnod-toomany-'))
    git(root, 'init', '-q')
    for (let i = 0; i < 30; i++) writeFileSync(join(root, `f${i}.ts`), 'x\n')
    expect(await scanChanges(root, '', { maxBytes: 200 })).toBe('too-many')
    const sink = { ...fakeSink(), sent: [] as any[] }
    sink.broadcast = (m: unknown) => { sink.sent.push(m) }
    const w = new ChangeWatcher(sink, 60_000)
    const fresh: string[][] = []
    w.on('fresh', (p: string[]) => fresh.push(p))
    w.statusMaxBytes = 200
    w.setRoot(root)
    await w.tick()
    expect(sink.sent.at(-1)).toEqual({ t: 'changes', repo: true, files: [], tooMany: true })
    expect(w.snapshot()).toEqual({ repo: true, files: [], tooMany: true })
    w.statusMaxBytes = undefined
    await w.tick()
    expect(sink.sent.at(-1).files).toHaveLength(30)
    expect(sink.sent.at(-1).tooMany).toBeUndefined()
    expect(fresh).toEqual([])
    w.stop()
  })
})
