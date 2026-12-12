// E01-REQ-17: Omnod's own session record. Atomic writes, a corrupt file reads as empty, the cap.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  loadAgentSettings, loadSessions, loadTranscript, markGone, MAX_SESSIONS_PER_PROJECT, MAX_TRANSCRIPT_ITEMS,
  flushStore, recordSession, saveAgentSettings, saveTranscript, stateDir, touch,
} from '../server/utils/store'
import { restoreItems } from '../server/utils/session'

// The store's file writes, watched: how many run at once, which targets got renamed into place,
// and a rename made to fail on demand.
const fsSpy = vi.hoisted(() => ({ active: 0, max: 0, renames: [] as string[], failRenames: 0 }))
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...real,
    writeFile: async (...a: Parameters<typeof real.writeFile>) => {
      fsSpy.active++
      fsSpy.max = Math.max(fsSpy.max, fsSpy.active)
      try {
        await new Promise(r => setTimeout(r, 5))
        return await real.writeFile(...a)
      } finally { fsSpy.active-- }
    },
    rename: async (from: string, to: string) => {
      if (fsSpy.failRenames > 0) { fsSpy.failRenames--; throw new Error('EIO') }
      fsSpy.renames.push(to)
      return real.rename(from, to)
    },
  }
})

const saved = { dir: process.env.OMNOD_STATE_DIR, xdg: process.env.XDG_STATE_HOME }
let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'omnod-store-'))
  process.env.OMNOD_STATE_DIR = dir
  Object.assign(fsSpy, { active: 0, max: 0, renames: [], failRenames: 0 })
})
afterEach(() => {
  process.env.OMNOD_STATE_DIR = saved.dir
  if (saved.xdg === undefined) delete process.env.XDG_STATE_HOME
  else process.env.XDG_STATE_HOME = saved.xdg
})

const entry = (id: string, at: number, label = 'hi') => ({ id, started: at, lastActive: at, label })

describe('state folder', () => {
  it('respects XDG_STATE_HOME when OMNOD_STATE_DIR is not set', () => {
    delete process.env.OMNOD_STATE_DIR
    process.env.XDG_STATE_HOME = '/x/state'
    expect(stateDir()).toBe('/x/state/omnod')
  })
})

describe('sessions.json', () => {
  it('records per project, newest first, written atomically with mode 0600', async () => {
    expect(await recordSession('/p/a', entry('s1', 1000, 'first'))).toBe(true)
    expect(await recordSession('/p/a', entry('s2', 2000, 'second'))).toBe(true)
    expect(await recordSession('/p/b', entry('s3', 3000))).toBe(true)
    expect(loadSessions('/p/a').map(e => e.id)).toEqual(['s2', 's1'])
    expect(loadSessions('/p/b').map(e => e.id)).toEqual(['s3'])
    expect(loadSessions('/p/none')).toEqual([])
    const file = join(dir, 'sessions.json')
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readdirSync(dir).filter(f => f.endsWith('.tmp'))).toEqual([])
    expect(JSON.parse(readFileSync(file, 'utf8')).version).toBe(1)
  })

  it('touch moves a session to the top; markGone marks it', async () => {
    await recordSession('/p/a', entry('s1', 1000))
    await recordSession('/p/a', entry('s2', 2000))
    expect(await touch('s1', 5000)).toBe(true)
    expect(loadSessions('/p/a').map(e => e.id)).toEqual(['s1', 's2'])
    expect(await markGone('s2')).toBe(true)
    expect(loadSessions('/p/a').find(e => e.id === 's2')?.gone).toBe(true)
    expect(await touch('nope')).toBe(false)
  })

  it('reads a corrupt or missing file as an empty list, and recording still works', async () => {
    expect(loadSessions('/p/a')).toEqual([])
    writeFileSync(join(dir, 'sessions.json'), '{"version":1,"projects":{"/p/a":[{"id":')
    expect(loadSessions('/p/a')).toEqual([])
    writeFileSync(join(dir, 'sessions.json'), JSON.stringify({ projects: { '/p/a': [{ id: '../evil' }, 'x', { id: 'ok', started: 1 }] } }))
    expect(loadSessions('/p/a').map(e => e.id)).toEqual(['ok'])
    expect(await recordSession('/p/a', entry('s9', 9))).toBe(true)
    expect(loadSessions('/p/a').map(e => e.id)).toEqual(['s9', 'ok'])
  })

  it('keeps at most 50 sessions per project and drops the oldest with their transcripts', async () => {
    for (let i = 0; i < MAX_SESSIONS_PER_PROJECT + 3; i++) {
      await recordSession('/p/a', entry(`s${i}`, 1000 + i))
      await saveTranscript(`s${i}`, [{ k: 'user', id: 1, text: `q${i}` }])
    }
    const list = loadSessions('/p/a')
    expect(list).toHaveLength(MAX_SESSIONS_PER_PROJECT)
    expect(list.at(-1)!.id).toBe('s3')
    expect(loadTranscript('s0')).toEqual([])
    expect(loadTranscript('s3')).toHaveLength(1)
  })

  it('a failed write returns false and does not throw', async () => {
    const file = join(dir, 'blocked')
    writeFileSync(file, 'not a folder')
    process.env.OMNOD_STATE_DIR = join(file, 'sub')
    expect(await recordSession('/p/a', entry('s1', 1))).toBe(false)
    expect(loadSessions('/p/a')).toEqual([])
  })

  it('refuses ids that are not plain ids', async () => {
    expect(await recordSession('/p/a', entry('../../etc', 1))).toBe(false)
    expect(await saveTranscript('../x', [])).toBe(false)
  })
})

describe('transcripts', () => {
  it('saves with mode 0600, caps the items, and restores them with fresh ids', async () => {
    const items = Array.from({ length: MAX_TRANSCRIPT_ITEMS + 5 }, (_, i) => ({ k: 'agent', id: i + 1, text: `t${i}` }))
    expect(await saveTranscript('abc-1', items)).toBe(true)
    expect(statSync(join(dir, 'transcripts', 'abc-1.json')).mode & 0o777).toBe(0o600)
    const back = loadTranscript('abc-1')
    expect(back).toHaveLength(MAX_TRANSCRIPT_ITEMS)
    expect(back[0]).toMatchObject({ text: 't5' })
    const restored = restoreItems(back)
    expect(new Set(restored.map(i => i.id)).size).toBe(restored.length)
    expect(restored[0]!.id).not.toBe(6)
  })

  it('vets kinds on restore and drops unknown ones', () => {
    const r = restoreItems([
      { k: 'user', text: 'hi', files: ['a.ts', 3] }, { k: 'ended' }, { k: 'evil', html: '<x>' },
      { k: 'note', text: 'n', tone: 'error' }, { k: 'stopped' }, { k: 'error', title: 'T', detail: 'D' }, { k: 'step', text: 5 },
    ])
    expect(r.map(i => i.k)).toEqual(['user', 'note', 'stopped', 'error', 'step'])
    expect((r[0] as any).files).toEqual(['a.ts'])
    expect((r[4] as any).text).toBe('')
  })

  it('a corrupt transcript reads as empty', () => {
    mkdirSync(join(dir, 'transcripts'), { recursive: true })
    writeFileSync(join(dir, 'transcripts', 'bad.json'), '[[[')
    expect(loadTranscript('bad')).toEqual([])
    expect(loadTranscript('missing')).toEqual([])
  })
})

describe('settings.json', () => {
  it('merges per agent, removes keys given as undefined, 0600', async () => {
    expect(await saveAgentSettings('claude', { model: 'haiku' })).toBe(true)
    expect(await saveAgentSettings('claude', { mode: 'plan' })).toBe(true)
    expect(loadAgentSettings('claude')).toEqual({ model: 'haiku', mode: 'plan' })
    await saveAgentSettings('claude', { model: undefined })
    expect(loadAgentSettings('claude')).toEqual({ mode: 'plan' })
    expect(loadAgentSettings('other')).toEqual({})
    expect(statSync(join(dir, 'settings.json')).mode & 0o777).toBe(0o600)
    expect(existsSync(join(dir, 'settings.json'))).toBe(true)
  })

  it('a corrupt settings file reads as empty', () => {
    writeFileSync(join(dir, 'settings.json'), 'nope')
    expect(loadAgentSettings('claude')).toEqual({})
    chmodSync(join(dir, 'settings.json'), 0o600)
  })
})

describe('writes off the event loop (single-flight per file)', () => {
  const file = () => join(dir, 'transcripts', 'chat-1.json')
  const items = (n: number) => [{ k: 'agent', id: 1, text: `v${n}` }]
  const onDisk = () => JSON.parse(readFileSync(file(), 'utf8')).items[0].text

  it('returns before the file is written; reads see the new content at once', async () => {
    const saving = saveTranscript('chat-1', items(1))
    expect(existsSync(file())).toBe(false)
    expect(loadTranscript('chat-1')).toEqual(items(1))
    expect(await saving).toBe(true)
    expect(onDisk()).toBe('v1')
  })

  it('coalesces: one write in flight, the waiting one replaced by the newest, which wins', async () => {
    const saves = [1, 2, 3, 4].map(n => saveTranscript('chat-1', items(n)))
    expect(loadTranscript('chat-1')[0]).toMatchObject({ text: 'v4' })
    expect(await Promise.all(saves)).toEqual([true, true, true, true])
    // v1 was in flight; v2 and v3 were replaced while they waited.
    expect(fsSpy.renames.filter(f => f === file())).toHaveLength(2)
    expect(fsSpy.max).toBe(1)
    expect(onDisk()).toBe('v4')
  })

  it('builds a save\'s content only when its write starts: a replaced save is never built', async () => {
    const built: number[] = []
    const producer = (n: number) => () => { built.push(n); return items(n) }
    const saves = [1, 2, 3].map(n => saveTranscript('chat-1', producer(n)))
    expect(await Promise.all(saves)).toEqual([true, true, true])
    expect(built).toEqual([1, 3])
    expect(onDisk()).toBe('v3')
    // A read before the write builds it once; the write reuses it.
    built.length = 0
    const saving = saveTranscript('chat-1', producer(4))
    expect(loadTranscript('chat-1')[0]).toMatchObject({ text: 'v4' })
    expect(await saving).toBe(true)
    expect(built).toEqual([4])
  })

  it('keeps order per file: a later save wins over an earlier one, a removal over a save', async () => {
    void saveTranscript('chat-1', items(1))
    await recordSession('/p/a', entry('s1', 1))
    void saveTranscript('chat-1', items(2))
    await flushStore()
    expect(onDisk()).toBe('v2')
    // Dropping a session past the cap removes its transcript even with a save still queued.
    for (let i = 0; i < MAX_SESSIONS_PER_PROJECT; i++) void recordSession('/p/a', entry(`k${i}`, 1000 + i))
    void saveTranscript('s1', items(3))
    expect(await recordSession('/p/a', entry('k-last', 5000))).toBe(true)
    await flushStore()
    expect(existsSync(join(dir, 'transcripts', 's1.json'))).toBe(false)
    expect(loadTranscript('s1')).toEqual([])
  })

  it('flushStore waits for every queued write, with no temp files left', async () => {
    for (let n = 1; n <= 5; n++) {
      void saveTranscript('chat-1', items(n))
      void saveAgentSettings('claude', { model: `m${n}` })
    }
    await flushStore()
    expect(onDisk()).toBe('v5')
    expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).agents.claude.model).toBe('m5')
    expect(readdirSync(join(dir, 'transcripts')).filter(f => f.endsWith('.tmp'))).toEqual([])
    expect(readdirSync(dir).filter(f => f.endsWith('.tmp'))).toEqual([])
  })

  it('a failed write leaves the old file whole and no temp file; reads fall back to it', async () => {
    expect(await saveTranscript('chat-1', items(1))).toBe(true)
    fsSpy.failRenames = 1
    expect(await saveTranscript('chat-1', items(2))).toBe(false)
    expect(onDisk()).toBe('v1')
    expect(loadTranscript('chat-1')).toEqual(items(1))
    expect(statSync(file()).mode & 0o777).toBe(0o600)
    expect(readdirSync(join(dir, 'transcripts'))).toEqual(['chat-1.json'])
    // The next save goes through.
    expect(await saveTranscript('chat-1', items(3))).toBe(true)
    expect(onDisk()).toBe('v3')
  })

  it('a failed write followed by a newer one: the newer one lands', async () => {
    fsSpy.failRenames = 1
    const first = saveTranscript('chat-1', items(1))
    const second = saveTranscript('chat-1', items(2))
    expect(await first).toBe(false)
    expect(await second).toBe(true)
    expect(onDisk()).toBe('v2')
  })
})
