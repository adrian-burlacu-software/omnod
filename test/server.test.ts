// End to end against the production build: launcher, loopback guard, WebSocket, reconnect replay.
// Skipped when there is no build (`npm run build` first).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const ROOT = new URL('..', import.meta.url).pathname
const BUILT = existsSync(join(ROOT, '.output', 'server', 'index.mjs'))
const PORT = 49000 + Math.floor(Math.random() * 900)
const BASE = `http://127.0.0.1:${PORT}`
const WS = `ws://127.0.0.1:${PORT}/_ws`
let server: ChildProcess
let projects: string

type Msg = Record<string, any>
function client(origin?: string) {
  const ws = new WebSocket(WS, origin ? { headers: { Origin: origin } } as any : undefined)
  const got: Msg[] = []
  ws.addEventListener('message', ev => got.push(JSON.parse(String(ev.data))))
  const opened = new Promise<void>((res, rej) => {
    ws.addEventListener('open', () => res())
    ws.addEventListener('error', () => rej(new Error('ws error')))
  })
  // Each wait only looks past the message the previous wait matched, so an old delta or
  // busy:false from an earlier turn can never satisfy a later step.
  let from = 0
  const waitFor = async (pred: (m: Msg) => boolean, ms = 8000) => {
    const end = Date.now() + ms
    if (from > got.length) from = 0 // the test emptied `got`
    for (;;) {
      const i = got.findIndex((m, k) => k >= from && pred(m))
      const m = i === -1 ? undefined : got[i]
      if (m) { from = i + 1; return m }
      if (Date.now() > end) throw new Error('timed out; got ' + JSON.stringify(got.map(g => g.t)))
      await new Promise(r => setTimeout(r, 20))
    }
  }
  return { ws, got, opened, waitFor, send: (m: Msg) => ws.send(JSON.stringify(m)) }
}

describe.runIf(BUILT)('built server', () => {
  beforeAll(async () => {
    projects = mkdtempSync(join(tmpdir(), 'omnod-root-'))
    mkdirSync(join(projects, 'demo'))
    mkdirSync(join(projects, '.hidden'))
    await startServer()
  })
  async function startServer() {
    server = spawn(process.execPath, ['bin/omnod.mjs', '--port', String(PORT), '--no-open'], {
      cwd: ROOT,
      env: { ...process.env, OMNOD_CLAUDE: new URL('./fake-claude.mjs', import.meta.url).pathname, OMNOD_PROJECTS: projects, OMNOD_THEME_DIR: join(projects, 'no-theme') },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const end = Date.now() + 30000
    for (;;) {
      try { if ((await fetch(BASE + '/theme.css')).ok) break } catch { /* not up yet */ }
      if (Date.now() > end) throw new Error('server did not start')
      await new Promise(r => setTimeout(r, 200))
    }
  }
  afterAll(() => { server?.kill('SIGTERM') })

  it('serves the fallback theme with no-store and a lifted ink-secondary', async () => {
    const r = await fetch(BASE + '/theme.css')
    expect(r.headers.get('cache-control')).toBe('no-store')
    const css = await r.text()
    expect(css).toContain('--surface-base: #1a1b26;')
    expect(css).not.toContain('--ink-secondary: #565f89;')
  })

  it('serves the manifest and icons', async () => {
    const m = await (await fetch(BASE + '/manifest.webmanifest')).json()
    expect(m.display).toBe('standalone')
    expect(m.display_override[0]).toBe('fullscreen')
    for (const i of m.icons) expect((await fetch(BASE + i.src)).headers.get('content-type')).toBe('image/png')
  })

  it('refuses a non-loopback Host (DNS rebinding)', async () => {
    const r = await new Promise<number>((res) => {
      import('node:http').then(({ request }) => {
        const req = request({ host: '127.0.0.1', port: PORT, path: '/', headers: { Host: 'evil.example' } }, r => res(r.statusCode!))
        req.end()
      })
    })
    expect(r).toBe(403)
  })

  it('refuses a WebSocket from another origin', async () => {
    const c = client('https://evil.example')
    await expect(c.opened).rejects.toThrow()
  })

  it('lists project folders', async () => {
    const r = await (await fetch(BASE + '/api/projects')).json()
    expect(r.root).toBe(projects)
    expect(r.projects.map((p: any) => p.name)).toEqual(['demo'])
  })

  it('opens a project, asks, and replays a pending card after a reconnect', async () => {
    const a = client(`http://localhost:${PORT}`)
    await a.opened
    const hello = await a.waitFor(m => m.t === 'hello')
    expect(hello.agent).toBe('ready')

    a.send({ t: 'open', path: join(projects, 'nope') })
    expect((await a.waitFor(m => m.t === 'error')).message).toBe('That folder does not exist.')

    a.send({ t: 'open', path: join(projects, 'demo') })
    const opened = await a.waitFor(m => m.t === 'hello' && m.project)
    expect(opened.project.name).toBe('demo')

    a.send({ t: 'prompt', text: 'write hello.txt' })
    const card = await a.waitFor(m => m.t === 'card')
    expect(card.card).toMatchObject({ kind: 'permission', tool: 'Write', summary: 'hello.txt' })
    a.ws.close()

    const b = client()
    await b.opened
    const again = await b.waitFor(m => m.t === 'hello')
    expect(again.cards).toHaveLength(1)
    expect(again.cards[0].id).toBe(card.card.id)
    expect(again.items.map((i: any) => i.k)).toEqual(['user', 'step'])
    expect(existsSync(join(projects, 'demo', 'hello.txt'))).toBe(false)

    b.send({ t: 'allow', id: card.card.id })
    await b.waitFor(m => m.t === 'busy' && m.busy === false)
    expect(readFileSync(join(projects, 'demo', 'hello.txt'), 'utf8')).toBe('hi')
    b.ws.close()
  })

  it('steers: info in hello, mode, model, allow all, stop, attachments, path escape (story 1.2)', async () => {
    const demo = join(projects, 'demo')
    mkdirSync(join(demo, 'src'), { recursive: true })
    writeFileSync(join(demo, 'src', 'app.vue'), '<template>hi</template>')
    const c = client()
    await c.opened
    let hello = await c.waitFor(m => m.t === 'hello')
    if (!hello.info?.models?.length) {
      // the session's initialize answer may land just after this hello
      await c.waitFor(m => m.t === 'info' && m.info.models.length > 0)
      c.got.length = 0
      c.send({ t: 'recheck' })
      hello = await c.waitFor(m => m.t === 'hello')
    }
    expect(hello.info).toMatchObject({ mode: 'auto', allowAll: false })
    expect(JSON.stringify(hello)).not.toMatch(/secret|org-uuid/)

    const files = await (await fetch(BASE + '/api/files')).json()
    expect(files.files).toContain('src/app.vue')

    c.send({ t: 'mode', mode: 'bypassPermissions' })
    expect((await c.waitFor(m => m.t === 'error')).message).toBe('That mode is not offered.')
    c.send({ t: 'mode', mode: 'plan' })
    await c.waitFor(m => m.t === 'info' && m.info.mode === 'plan')
    c.send({ t: 'mode', mode: 'auto' })
    await c.waitFor(m => m.t === 'info' && m.info.mode === 'auto')
    c.send({ t: 'model', model: 'haiku' })
    await c.waitFor(m => m.t === 'info' && m.info.model === 'haiku')

    c.got.length = 0
    c.send({ t: 'prompt', text: 'read it', attachments: ['../../etc/passwd'] })
    const refused = await c.waitFor(m => m.t === 'error')
    expect(refused.message).toMatch(/outside the project/)
    expect(refused.refused).toBe('prompt')
    expect(c.got.some(m => m.t === 'item')).toBe(false)

    c.send({ t: 'prompt', text: 'what is this', attachments: ['src/app.vue'] })
    const user = await c.waitFor(m => m.t === 'item' && m.item.k === 'user')
    expect(user.item.files).toEqual(['src/app.vue'])
    await c.waitFor(m => m.t === 'busy' && m.busy === false)

    c.send({ t: 'allow_all', on: true })
    await c.waitFor(m => m.t === 'info' && m.info.allowAll === true)
    c.got.length = 0
    c.send({ t: 'prompt', text: 'write hello2.txt' })
    await c.waitFor(m => m.t === 'item' && m.item.k === 'step' && m.item.text === 'allowed: Write hello.txt')
    await c.waitFor(m => m.t === 'busy' && m.busy === false)
    expect(c.got.some(m => m.t === 'card')).toBe(false)
    c.send({ t: 'allow_all', on: false })
    await c.waitFor(m => m.t === 'info' && m.info.allowAll === false)

    c.send({ t: 'prompt', text: 'long please' })
    await c.waitFor(m => m.t === 'delta')
    c.send({ t: 'stop' })
    await c.waitFor(m => m.t === 'item' && m.item.k === 'stopped')
    c.ws.close()
  })

  it('shows the error card on a crash and starts again in the same folder', async () => {
    const c = client()
    await c.opened
    await c.waitFor(m => m.t === 'hello')
    c.send({ t: 'prompt', text: 'crash please' })
    const err = await c.waitFor(m => m.t === 'item' && m.item.k === 'error')
    expect(err.item.detail).toBe('Error: something broke')
    c.send({ t: 'prompt', text: 'hello?' })
    expect((await c.waitFor(m => m.t === 'error')).message).toMatch(/Start again/)
    c.send({ t: 'restart' })
    const h = await c.waitFor(m => m.t === 'hello' && m.ended === false)
    expect(h.project.name).toBe('demo')
    // Start again resumes the crashed session (review 3): prompts wait until it has started.
    expect(h.sessionId).toBeTruthy()
    if (h.info?.starting !== false) await c.waitFor(m => m.t === 'info' && m.info.starting === false)
    c.send({ t: 'prompt', text: 'say ok' })
    await c.waitFor(m => m.t === 'patch' || (m.t === 'delta' && m.text === 'ok'))
    c.ws.close()
  })

  it('picks up where you left off: start, restart the server, list, resume (E01-REQ-17/18)', async () => {
    const proj = join(projects, 'pickup')
    mkdirSync(proj)
    const a = client()
    await a.opened
    await a.waitFor(m => m.t === 'hello')
    a.send({ t: 'open', path: proj })
    const fresh = await a.waitFor(m => m.t === 'hello' && m.project?.name === 'pickup')
    expect(fresh.sessions).toEqual([])
    a.send({ t: 'prompt', text: 'banana' })
    const listed = await a.waitFor(m => m.t === 'sessions' && m.sessions.length === 1)
    const id = listed.sessions[0].id
    expect(listed.sessionId).toBe(id)
    expect(listed.sessions[0].label).toBe('banana')
    await a.waitFor(m => m.t === 'busy' && m.busy === false)
    // A second session, so the list has two and the first must be picked by hand.
    a.send({ t: 'new_session' })
    await a.waitFor(m => m.t === 'hello' && m.sessionId === null)
    a.send({ t: 'prompt', text: 'say ok' })
    await a.waitFor(m => m.t === 'sessions' && m.sessions.length === 2)
    await a.waitFor(m => m.t === 'busy' && m.busy === false)
    a.ws.close()

    server.kill('SIGTERM')
    await new Promise(r => server.once('exit', r))
    await startServer()

    const b = client()
    await b.opened
    const h0 = await b.waitFor(m => m.t === 'hello')
    expect(h0.project).toBeNull()
    b.send({ t: 'open', path: proj })
    const h = await b.waitFor(m => m.t === 'hello' && m.project?.name === 'pickup')
    expect(h.sessions.map((e: any) => e.label)).toEqual(['say ok', 'banana'])
    expect(h.sessionId).toBe(h.sessions[0].id) // the newest resumed by itself
    expect(h.items.map((i: any) => i.k)).toEqual(['user', 'agent'])

    b.send({ t: 'resume', id })
    const r = await b.waitFor(m => m.t === 'hello' && m.sessionId === id)
    expect(r.items[0]).toMatchObject({ k: 'user', text: 'banana' })
    // Prompts wait until the resumed session has started (review 4; refusal tested in resume.test.ts).
    if (r.info.starting !== false) await b.waitFor(m => m.t === 'info' && m.info.starting === false)
    b.send({ t: 'prompt', text: 'what did I ask before?' })
    await b.waitFor(m => m.t === 'item' && m.item.k === 'agent')
    await b.waitFor(m => m.t === 'busy' && m.busy === false)
    const last = await (async () => {
      b.got.length = 0
      b.send({ t: 'recheck' })
      return b.waitFor(m => m.t === 'hello')
    })()
    expect(last.items.at(-1)).toMatchObject({ k: 'agent', text: 'You asked: banana' })

    b.send({ t: 'resume', id: 'not-here' })
    expect((await b.waitFor(m => m.t === 'error')).message).toBe('That session is not in this project.')
    b.ws.close()
  })

  it('watches the changes: an outside edit arrives as changes, the open diff updates, one change card (E02)', async () => {
    const proj = join(projects, 'watched')
    mkdirSync(proj)
    const git = (...args: string[]) => spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd: proj })
    git('init', '-q')
    writeFileSync(join(proj, 'a.ts'), 'one\n')
    git('add', '.')
    git('commit', '-qm', 'init')
    const c = client()
    await c.opened
    await c.waitFor(m => m.t === 'hello')
    c.send({ t: 'open', path: proj })
    await c.waitFor(m => m.t === 'hello' && m.project?.name === 'watched')
    await c.waitFor(m => m.t === 'changes' && m.repo === true && m.files.length === 0)

    // INV-7: an edit from outside Omnod, as from a terminal, shows without a reload.
    appendFileSync(join(proj, 'a.ts'), 'two\n')
    const ch = await c.waitFor(m => m.t === 'changes' && m.files.length === 1, 6000)
    expect(ch.files[0]).toMatchObject({ path: 'a.ts', status: 'modified', add: 1, del: 0 })
    const card = await c.waitFor(m => m.t === 'item' && m.item.k === 'change')
    expect(card.item.path).toBe('a.ts')

    c.send({ t: 'diff', path: 'a.ts' })
    expect(await c.waitFor(m => m.t === 'diff')).toMatchObject({ path: 'a.ts', staged: 'one\n', working: 'one\ntwo\n' })
    appendFileSync(join(proj, 'a.ts'), 'three\n')
    expect(await c.waitFor(m => m.t === 'diff', 6000)).toMatchObject({ path: 'a.ts', working: 'one\ntwo\nthree\n' })
    // Still one card for the file.
    await c.waitFor(m => m.t === 'changes' && m.files[0]?.add === 2)
    expect(c.got.filter(m => m.t === 'item' && m.item.k === 'change')).toHaveLength(1)

    c.send({ t: 'diff', path: '../../etc/passwd' })
    expect((await c.waitFor(m => m.t === 'error')).message).toMatch(/outside the project/)
    c.got.length = 0
    c.send({ t: 'recheck' })
    const h = await c.waitFor(m => m.t === 'hello')
    expect(h.changes.files.map((f: any) => f.path)).toEqual(['a.ts'])
    c.ws.close()
  })

  it('nods: rejects one change on disk, then refuses a nod on a file that moved on (E02-REQ-09, E02-REQ-10)', async () => {
    const proj = join(projects, 'nodded')
    mkdirSync(proj)
    const git = (...args: string[]) => spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd: proj, encoding: 'utf8' })
    const lines = (f: (i: number) => string) => Array.from({ length: 50 }, (_, i) => f(i + 1) + '\n').join('')
    git('init', '-q')
    writeFileSync(join(proj, 'a.ts'), lines(i => `line ${i}`))
    git('add', '.')
    git('commit', '-qm', 'init')
    const c = client()
    await c.opened
    await c.waitFor(m => m.t === 'hello')
    c.send({ t: 'open', path: proj })
    await c.waitFor(m => m.t === 'hello' && m.project?.name === 'nodded')
    await c.waitFor(m => m.t === 'changes' && m.repo === true && m.files.length === 0)
    writeFileSync(join(proj, 'a.ts'), lines(i => (i === 3 ? 'THREE' : i === 40 ? 'FORTY' : `line ${i}`)))
    await c.waitFor(m => m.t === 'changes' && m.files.length === 1, 6000)

    c.send({ t: 'diff', path: 'a.ts' })
    const d = await c.waitFor(m => m.t === 'diff' && m.working?.includes('FORTY'))
    expect(d.stagedHash).toMatch(/^100644:/)
    // Reject the second change (line 40): the new diff comes first, then the reply with Undo.
    c.send({ t: 'nod', rid: 1, path: 'a.ts', scope: 'change', index: 1, verdict: 'reject', stagedHash: d.stagedHash, workingHash: d.workingHash })
    const after = await c.waitFor(m => m.t === 'diff' || m.t === 'nod')
    expect(after.t).toBe('diff')
    expect(after.working).toBe(lines(i => (i === 3 ? 'THREE' : `line ${i}`)))
    const r = await c.waitFor(m => m.t === 'nod')
    expect(r).toMatchObject({ rid: 1, ok: true, undo: { what: 'change 2 in a.ts' } })
    expect(readFileSync(join(proj, 'a.ts'), 'utf8')).toBe(lines(i => (i === 3 ? 'THREE' : `line ${i}`)))
    // Omnod's own write makes no new change card.
    expect(c.got.filter(m => m.t === 'item' && m.item.k === 'change')).toHaveLength(1)

    // The agent writes after the phone's diff: the nod is refused, nothing is written, the diff refreshes.
    writeFileSync(join(proj, 'a.ts'), 'agent wrote this\n')
    c.send({ t: 'nod', rid: 2, path: 'a.ts', scope: 'file', verdict: 'reject', stagedHash: after.stagedHash, workingHash: after.workingHash })
    const fresh = await c.waitFor(m => m.t === 'diff' || m.t === 'nod')
    expect(fresh).toMatchObject({ t: 'diff', working: 'agent wrote this\n' })
    expect(await c.waitFor(m => m.t === 'nod')).toMatchObject({ rid: 2, ok: false, stale: true, message: 'The file changed. Here is the new diff.' })
    expect(readFileSync(join(proj, 'a.ts'), 'utf8')).toBe('agent wrote this\n')

    // Undo is refused now: the file is no longer as the reject left it.
    c.send({ t: 'undo', rid: 3, token: r.undo.token })
    expect(await c.waitFor(m => m.t === 'undo')).toMatchObject({ rid: 3, ok: false, message: 'a.ts changed since. Nothing was undone.' })
    expect(readFileSync(join(proj, 'a.ts'), 'utf8')).toBe('agent wrote this\n')
    c.ws.close()
  })
  it('creates a project from the phone: git, opened, no changes; a bad or taken name is refused (E02-REQ-11)', async () => {
    const c = client()
    await c.opened
    await c.waitFor(m => m.t === 'hello')
    c.send({ t: 'create_project', name: '../x' })
    expect(await c.waitFor(m => m.t === 'error')).toMatchObject({ refused: 'create', message: expect.stringMatching(/^Use 1 to 64 letters/) })
    expect(existsSync(join(projects, '..', 'x'))).toBe(false)

    c.send({ t: 'create_project', name: 'fresh' })
    const h = await c.waitFor(m => m.t === 'hello' && m.project?.name === 'fresh')
    expect(h.project.path).toBe(join(projects, 'fresh'))
    expect(existsSync(join(projects, 'fresh', '.git'))).toBe(true)
    expect(spawnSync('git', ['remote'], { cwd: join(projects, 'fresh'), encoding: 'utf8' }).stdout).toBe('')
    await c.waitFor(m => m.t === 'changes' && m.repo === true && m.files.length === 0)
    expect(c.got.some(m => m.t === 'notice')).toBe(false)

    c.send({ t: 'create_project', name: 'fresh' })
    expect(await c.waitFor(m => m.t === 'error')).toMatchObject({ refused: 'create', message: 'A project named fresh already exists' })
    c.ws.close()
  })

  it('sets up git by itself in a plain folder with files, and says so (E02-REQ-12)', async () => {
    const proj = join(projects, 'plain')
    mkdirSync(proj)
    writeFileSync(join(proj, 'notes.txt'), 'hi\n')
    const c = client()
    await c.opened
    await c.waitFor(m => m.t === 'hello')
    c.send({ t: 'open', path: proj })
    await c.waitFor(m => m.t === 'hello' && m.project?.name === 'plain')
    expect(await c.waitFor(m => m.t === 'notice')).toEqual({ t: 'notice', text: 'Set up git in plain (no remote)' })
    await c.waitFor(m => m.t === 'changes' && m.repo === true && m.files.length === 0)
    c.ws.close()
  })

  it('browses and reads: folders on demand, the open file live, binary, deleted, a link out refused (E03)', async () => {
    const proj = join(projects, 'browsed')
    mkdirSync(join(proj, 'server'), { recursive: true })
    const git = (...args: string[]) => spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd: proj, encoding: 'utf8' })
    git('init', '-q')
    writeFileSync(join(proj, 'app.vue'), '<template />\n')
    writeFileSync(join(proj, 'server', 'a.ts'), 'one\n')
    writeFileSync(join(proj, 'img.png'), Buffer.from([0x89, 0x50, 0, 1]))
    git('add', '.')
    git('commit', '-qm', 'init')
    symlinkSync('/', join(proj, 'up'))
    const before = git('status', '--porcelain')
    const c = client()
    await c.opened
    await c.waitFor(m => m.t === 'hello')
    c.send({ t: 'open', path: proj })
    await c.waitFor(m => m.t === 'hello' && m.project?.name === 'browsed')

    c.send({ t: 'ls', dir: '' })
    expect(await c.waitFor(m => m.t === 'ls')).toEqual({
      t: 'ls', dir: '', project: proj,
      entries: [{ name: 'server', kind: 'dir' }, { name: 'app.vue', kind: 'file' }, { name: 'img.png', kind: 'file' }, { name: 'up', kind: 'link-out' }],
    })
    c.send({ t: 'ls', dir: 'server' })
    expect(await c.waitFor(m => m.t === 'ls')).toMatchObject({ dir: 'server', entries: [{ name: 'a.ts', kind: 'file' }] })
    c.send({ t: 'ls', dir: 'up' })
    expect(await c.waitFor(m => m.t === 'ls')).toMatchObject({ dir: 'up', error: 'Outside the project' })

    c.send({ t: 'read', path: 'img.png' })
    expect(await c.waitFor(m => m.t === 'read')).toEqual({ t: 'read', path: 'img.png', text: null, binary: true })
    c.send({ t: 'read', path: 'up/etc/passwd' })
    expect(await c.waitFor(m => m.t === 'read')).toMatchObject({ path: 'up/etc/passwd', text: null, note: 'Outside the project' })

    // The open file follows the agent's edits, then says when it is deleted.
    c.send({ t: 'read', path: 'server/a.ts' })
    expect(await c.waitFor(m => m.t === 'read')).toMatchObject({ t: 'read', path: 'server/a.ts', text: 'one\n', eol: 'lf' })
    appendFileSync(join(proj, 'server', 'a.ts'), 'two\n')
    expect(await c.waitFor(m => m.t === 'read', 6000)).toMatchObject({ path: 'server/a.ts', text: 'one\ntwo\n' })
    // INV-7: the same edit is in the Changes list the tree's dots come from.
    // (The list goes out in the same poll, just before the file.)
    expect(c.got.some(m => m.t === 'changes' && m.files.some((f: any) => f.path === 'server/a.ts'))).toBe(true)
    rmSync(join(proj, 'server', 'a.ts'))
    expect(await c.waitFor(m => m.t === 'read', 6000)).toEqual({ t: 'read', path: 'server/a.ts', text: null, deleted: true })
    c.send({ t: 'read_close' })
    writeFileSync(join(proj, 'server', 'a.ts'), 'one\n')
    await c.waitFor(m => m.t === 'changes' && !m.files.some((f: any) => f.path === 'server/a.ts'), 6000)
    expect(c.got.filter(m => m.t === 'read').at(-1)).toMatchObject({ deleted: true })
    // Read-only: git and the files are as they were (but for the test's own edits, now undone).
    expect(git('status', '--porcelain').stdout).toBe(before.stdout)
    c.ws.close()
  })

  it('fixes by hand: a save is staged on its own, makes no chat card, a stale save is refused (story 3.3)', async () => {
    const proj = join(projects, 'fixed')
    mkdirSync(proj)
    const git = (...args: string[]) => spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd: proj, encoding: 'utf8' })
    git('init', '-q')
    writeFileSync(join(proj, 'a.ts'), 'one\ntwo\n')
    git('add', '.')
    git('commit', '-qm', 'init')
    const c = client()
    await c.opened
    await c.waitFor(m => m.t === 'hello')
    c.send({ t: 'open', path: proj })
    await c.waitFor(m => m.t === 'hello' && m.project?.name === 'fixed')
    await c.waitFor(m => m.t === 'changes' && m.repo === true)
    c.send({ t: 'read', path: 'a.ts' })
    const r = await c.waitFor(m => m.t === 'read' && m.path === 'a.ts')
    c.send({ t: 'save', rid: 7, path: 'a.ts', base: r.hash, text: 'ONE\ntwo\n', eol: r.eol })
    expect(await c.waitFor(m => m.t === 'save')).toMatchObject({ rid: 7, path: 'a.ts', ok: true })
    expect(readFileSync(join(proj, 'a.ts'), 'utf8')).toBe('ONE\ntwo\n')
    // Accepted on its own: staged, so nothing left in Changes; no change card.
    expect(git('diff', '--', 'a.ts').stdout).toBe('')
    expect(git('show', ':0:a.ts').stdout).toBe('ONE\ntwo\n')
    expect(git('log', '--oneline').stdout.trim().split('\n')).toHaveLength(1)
    await new Promise(r => setTimeout(r, 2000))
    expect(c.got.filter(m => m.t === 'item' && m.item.k === 'change')).toHaveLength(0)
    // A stale base: refused with the disk's version, nothing written.
    writeFileSync(join(proj, 'a.ts'), 'agent\n')
    c.send({ t: 'save', rid: 8, path: 'a.ts', base: r.hash, text: 'mine\n' })
    expect(await c.waitFor(m => m.t === 'save')).toMatchObject({ rid: 8, ok: false, conflict: { text: 'agent\n' } })
    expect(readFileSync(join(proj, 'a.ts'), 'utf8')).toBe('agent\n')
    c.send({ t: 'save', rid: 9, path: '../x', base: 'h', text: 'x' })
    expect(await c.waitFor(m => m.t === 'save')).toMatchObject({ rid: 9, ok: false, message: 'Outside the project' })
    c.ws.close()
  })
})
