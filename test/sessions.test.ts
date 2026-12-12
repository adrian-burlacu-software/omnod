// Matrix rows E01-REQ-01 (not found) and E01-REQ-02 (a missing folder is refused).
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { probeAgent } from '../server/utils/claude'
import { sessionManager } from '../server/utils/sessions'

const saved = { PATH: process.env.PATH, OMNOD_CLAUDE: process.env.OMNOD_CLAUDE }
afterEach(async () => {
  process.env.PATH = saved.PATH
  if (saved.OMNOD_CLAUDE === undefined) delete process.env.OMNOD_CLAUDE
  else process.env.OMNOD_CLAUDE = saved.OMNOD_CLAUDE
  await sessionManager.stopAll()
})

describe('agent discovery', () => {
  it('reports not-found when claude is not on PATH, and offers nothing to install', async () => {
    delete process.env.OMNOD_CLAUDE
    process.env.PATH = mkdtempSync(join(tmpdir(), 'omnod-empty-'))
    expect(await probeAgent()).toBe('not-found')
  })
})

describe('openProject', () => {
  it('refuses a folder that does not exist', async () => {
    expect(await sessionManager.openProject('/nope/does/not/exist')).toBe('That folder does not exist.')
  })
  it('refuses an empty path', async () => {
    expect(await sessionManager.openProject('  ')).toBe('Pick a folder.')
  })
})

describe('switching projects (INV-1)', () => {
  it('refuses to switch while a permission card is pending', async () => {
    process.env.OMNOD_CLAUDE = new URL('./fake-claude.mjs', import.meta.url).pathname
    const root = mkdtempSync(join(tmpdir(), 'omnod-switch-'))
    const a = join(root, 'alpha'), b = join(root, 'beta')
    mkdirSync(a); mkdirSync(b)
    expect(await sessionManager.openProject(a)).toBeNull()
    const s = sessionManager.currentSession()!
    s.prompt('write hello.txt')
    const end = Date.now() + 8000
    while (s.cards.length === 0) {
      if (Date.now() > end) throw new Error('no card')
      await new Promise(r => setTimeout(r, 10))
    }
    expect(await sessionManager.openProject(b)).toBe('Claude is still working in alpha. Answer it or wait, then switch.')
    expect(sessionManager.currentSession()).toBe(s)
    expect(s.cards).toHaveLength(1)
  })
})
