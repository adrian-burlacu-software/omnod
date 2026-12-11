import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { authStatus, findClaude } from '../server/utils/claude'

const FAKE = new URL('./fake-claude.mjs', import.meta.url).pathname

describe('findClaude', () => {
  it('honours OMNOD_CLAUDE', () => {
    expect(findClaude({ OMNOD_CLAUDE: FAKE, PATH: '' })).toBe(FAKE)
    expect(findClaude({ OMNOD_CLAUDE: '/nope/claude', PATH: '' })).toBeNull()
  })
  it('searches PATH for an executable file', () => {
    const d = mkdtempSync(join(tmpdir(), 'omnod-path-'))
    const notExec = mkdtempSync(join(tmpdir(), 'omnod-path-'))
    writeFileSync(join(notExec, 'claude'), '')
    writeFileSync(join(d, 'claude'), '#!/bin/sh\n')
    chmodSync(join(d, 'claude'), 0o755)
    expect(findClaude({ PATH: `/nonexistent:${notExec}:${d}` })).toBe(join(d, 'claude'))
    expect(findClaude({ PATH: `/nonexistent:${notExec}` })).toBeNull()
  })
})

describe('authStatus (INV-6)', () => {
  it('keeps only loggedIn', async () => {
    expect(await authStatus(FAKE)).toEqual({ loggedIn: true })
  })
  it('reports signed out', async () => {
    process.env.FAKE_CLAUDE_LOGGED_IN = 'false'
    try {
      expect(await authStatus(FAKE)).toEqual({ loggedIn: false })
    } finally {
      delete process.env.FAKE_CLAUDE_LOGGED_IN
    }
  })
  it('gives null for a binary that does not answer', async () => {
    expect(await authStatus('/nonexistent/claude')).toBeNull()
  })
})
