#!/usr/bin/env node
// A scripted stand-in for `claude` (reached through OMNOD_CLAUDE). It replays the spike fixture and
// reads control responses on stdin. The prompt text picks the script:
//   "write"    -> the fixture's Write turn; waits for allow/deny (allow writes the file, deny does not)
//   "question" -> an AskUserQuestion request; replies with what it received
//   "stop"     -> the fixture's interrupted turn (late deltas, then error_during_execution)
//   "crash"    -> a few deltas, a line on stderr, then exit 3 mid-turn
//   "signout"  -> a result in the CLI's not-logged-in wording
//   anything else -> the fixture's "ok" turn, with malformed lines mixed in
// `auth status --json` prints FAKE_CLAUDE_LOGGED_IN (default true) plus fields Omnod must drop.
import { readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
if (args[0] === 'auth') {
  const loggedIn = process.env.FAKE_CLAUDE_LOGGED_IN !== 'false'
  process.stdout.write(JSON.stringify({ loggedIn, authMethod: 'claude.ai', email: 'secret@example.com', orgId: 'org-secret' }) + '\n')
  process.exit(0)
}
if (process.env.FAKE_CLAUDE_ARGS_OUT) writeFileSync(process.env.FAKE_CLAUDE_ARGS_OUT, JSON.stringify({ args, hasKey: 'ANTHROPIC_API_KEY' in process.env, marker: process.env.FAKE_ENV_MARKER ?? null }))

const HERE = dirname(fileURLToPath(import.meta.url))
const fixture = readFileSync(join(HERE, 'fixtures', 'spike-events.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
const initResp = fixture.find(m => m.type === 'control_response')
const turns = []
let cur = []
for (const m of fixture) {
  if (m === initResp) continue
  cur.push(m)
  if (m.type === 'result') { turns.push(cur); cur = [] }
}
const [writeTurn, denyTurn, stopTurn, okTurn] = turns
const out = m => process.stdout.write((typeof m === 'string' ? m : JSON.stringify(m)) + '\n')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const fix = m => JSON.parse(JSON.stringify(m).replaceAll('/home/user/project', process.cwd()))

const waiting = new Map()
const lines = createInterface({ input: process.stdin })
const queue = []
let wake = null
lines.on('line', (l) => {
  let m
  try { m = JSON.parse(l) } catch { return }
  if (m.type === 'control_request' && m.request?.subtype === 'initialize') return out(initResp)
  if (m.type === 'control_response') {
    const w = waiting.get(m.response?.request_id)
    if (w) { waiting.delete(m.response.request_id); w(m.response.response) }
    return
  }
  if (m.type === 'user') { queue.push(m.message.content); if (wake) { const w = wake; wake = null; w() } }
})
lines.on('close', () => process.exit(0))

const ask = id => new Promise(res => waiting.set(id, res))
async function replay(msgs) { for (const m of msgs) { out(fix(m)); await sleep(2) } }
const reqIndex = t => t.findIndex(m => m.type === 'control_request')

async function runWrite() {
  const i = reqIndex(writeTurn)
  await replay(writeTurn.slice(0, i))
  const req = fix(writeTurn[i])
  out(req)
  const ans = await ask(req.request_id)
  if (ans.behavior === 'allow') {
    const input = ans.updatedInput
    writeFileSync(input.file_path, input.content)
    await replay(writeTurn.slice(i + 1))
  } else {
    await replay(denyTurn.slice(reqIndex(denyTurn) + 1))
  }
}

async function runQuestion() {
  const id = 'q-' + Date.now()
  const input = { questions: [{ question: 'Which colour?', header: 'Colour', multiSelect: false, options: [{ label: 'Red', description: 'warm' }, { label: 'Blue' }] }] }
  out({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', display_name: 'AskUserQuestion', input, tool_use_id: 'toolu_q' } })
  const ans = await ask(id)
  const said = ans.behavior === 'allow' ? JSON.stringify(ans.updatedInput.answers) : ans.message
  out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, parent_tool_use_id: null })
  out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'You said ' + said } }, parent_tool_use_id: null })
  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'You said ' + said }] }, parent_tool_use_id: null })
  out({ type: 'result', subtype: 'success', is_error: false, result: 'You said ' + said })
}

async function runCrash() {
  out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, parent_tool_use_id: null })
  out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Working on' } }, parent_tool_use_id: null })
  await sleep(20)
  process.stderr.write('\x1b[31mError: something broke\x1b[0m\n')
  await sleep(20)
  process.exit(3)
}

async function runSignout() {
  out({ type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text: 'Not logged in · Please run /login' }] }, parent_tool_use_id: null })
  out({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' })
}

async function runOk() {
  out('this is not json')
  out('{"type": broken')
  await replay(okTurn)
}

for (;;) {
  if (!queue.length) await new Promise(r => { wake = r })
  const text = String(queue.shift())
  if (/crash/i.test(text)) await runCrash()
  else if (/question/i.test(text)) await runQuestion()
  else if (/write/i.test(text)) await runWrite()
  else if (/stop/i.test(text)) await replay(stopTurn)
  else if (/signout/i.test(text)) await runSignout()
  else await runOk()
}
