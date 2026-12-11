// Every test run keeps Omnod's state and the fake CLI's sessions in fresh temp folders, never in
// the user's ~/.local/state/omnod. Child processes (the built server, the fake CLI) inherit these.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.OMNOD_STATE_DIR = mkdtempSync(join(tmpdir(), 'omnod-state-'))
process.env.FAKE_CLAUDE_SESSIONS = mkdtempSync(join(tmpdir(), 'omnod-fake-sessions-'))
