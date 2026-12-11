// End to end against the production build: launcher, loopback guard, WebSocket, reconnect replay.
// Skipped when there is no build (`npm run build` first).
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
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
  const waitFor = async (pred: (m: Msg) => boolean, ms = 8000) => {
    const end = Date.now() + ms
    for (;;) {
      const m = got.find(pred)
      if (m) return m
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
  })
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
    c.send({ t: 'prompt', text: 'say ok' })
    await c.waitFor(m => m.t === 'patch' || (m.t === 'delta' && m.text === 'ok'))
    c.ws.close()
  })
})
