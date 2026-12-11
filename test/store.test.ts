// E01-REQ-17: Omnod's own session record. Atomic writes, a corrupt file reads as empty, the cap.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  loadAgentSettings, loadSessions, loadTranscript, markGone, MAX_SESSIONS_PER_PROJECT, MAX_TRANSCRIPT_ITEMS,
  recordSession, saveAgentSettings, saveTranscript, stateDir, touch,
} from '../server/utils/store'
import { restoreItems } from '../server/utils/session'

const saved = { dir: process.env.OMNOD_STATE_DIR, xdg: process.env.XDG_STATE_HOME }
let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'omnod-store-'))
  process.env.OMNOD_STATE_DIR = dir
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
  it('records per project, newest first, written atomically with mode 0600', () => {
    expect(recordSession('/p/a', entry('s1', 1000, 'first'))).toBe(true)
    expect(recordSession('/p/a', entry('s2', 2000, 'second'))).toBe(true)
    expect(recordSession('/p/b', entry('s3', 3000))).toBe(true)
    expect(loadSessions('/p/a').map(e => e.id)).toEqual(['s2', 's1'])
    expect(loadSessions('/p/b').map(e => e.id)).toEqual(['s3'])
    expect(loadSessions('/p/none')).toEqual([])
    const file = join(dir, 'sessions.json')
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readdirSync(dir).filter(f => f.endsWith('.tmp'))).toEqual([])
    expect(JSON.parse(readFileSync(file, 'utf8')).version).toBe(1)
  })

  it('touch moves a session to the top; markGone marks it', () => {
    recordSession('/p/a', entry('s1', 1000))
    recordSession('/p/a', entry('s2', 2000))
    expect(touch('s1', 5000)).toBe(true)
    expect(loadSessions('/p/a').map(e => e.id)).toEqual(['s1', 's2'])
    expect(markGone('s2')).toBe(true)
    expect(loadSessions('/p/a').find(e => e.id === 's2')?.gone).toBe(true)
    expect(touch('nope')).toBe(false)
  })

  it('reads a corrupt or missing file as an empty list, and recording still works', () => {
    expect(loadSessions('/p/a')).toEqual([])
    writeFileSync(join(dir, 'sessions.json'), '{"version":1,"projects":{"/p/a":[{"id":')
    expect(loadSessions('/p/a')).toEqual([])
    writeFileSync(join(dir, 'sessions.json'), JSON.stringify({ projects: { '/p/a': [{ id: '../evil' }, 'x', { id: 'ok', started: 1 }] } }))
    expect(loadSessions('/p/a').map(e => e.id)).toEqual(['ok'])
    expect(recordSession('/p/a', entry('s9', 9))).toBe(true)
    expect(loadSessions('/p/a').map(e => e.id)).toEqual(['s9', 'ok'])
  })

  it('keeps at most 50 sessions per project and drops the oldest with their transcripts', () => {
    for (let i = 0; i < MAX_SESSIONS_PER_PROJECT + 3; i++) {
      recordSession('/p/a', entry(`s${i}`, 1000 + i))
      saveTranscript(`s${i}`, [{ k: 'user', id: 1, text: `q${i}` }])
    }
    const list = loadSessions('/p/a')
    expect(list).toHaveLength(MAX_SESSIONS_PER_PROJECT)
    expect(list.at(-1)!.id).toBe('s3')
    expect(loadTranscript('s0')).toEqual([])
    expect(loadTranscript('s3')).toHaveLength(1)
  })

  it('a failed write returns false and does not throw', () => {
    const file = join(dir, 'blocked')
    writeFileSync(file, 'not a folder')
    process.env.OMNOD_STATE_DIR = join(file, 'sub')
    expect(recordSession('/p/a', entry('s1', 1))).toBe(false)
    expect(loadSessions('/p/a')).toEqual([])
  })

  it('refuses ids that are not plain ids', () => {
    expect(recordSession('/p/a', entry('../../etc', 1))).toBe(false)
    expect(saveTranscript('../x', [])).toBe(false)
  })
})

describe('transcripts', () => {
  it('saves with mode 0600, caps the items, and restores them with fresh ids', () => {
    const items = Array.from({ length: MAX_TRANSCRIPT_ITEMS + 5 }, (_, i) => ({ k: 'agent', id: i + 1, text: `t${i}` }))
    expect(saveTranscript('abc-1', items)).toBe(true)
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
  it('merges per agent, removes keys given as undefined, 0600', () => {
    expect(saveAgentSettings('claude', { model: 'haiku' })).toBe(true)
    expect(saveAgentSettings('claude', { mode: 'plan' })).toBe(true)
    expect(loadAgentSettings('claude')).toEqual({ model: 'haiku', mode: 'plan' })
    saveAgentSettings('claude', { model: undefined })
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
