#!/usr/bin/env node
// A scripted stand-in for `claude` (reached through OMNOD_CLAUDE). It replays the spike fixture and
// reads control responses on stdin. The prompt text picks the script:
//   "write"    -> the fixture's Write turn; waits for allow/deny (allow writes the file, deny does not)
//   "question" -> an AskUserQuestion request; replies with what it received
//   "stop"     -> the fixture's interrupted turn (late deltas, then error_during_execution)
//   "long"     -> streams deltas until an interrupt arrives, then two late deltas and
//                 error_during_execution (as the real CLI does)
//   "plan"     -> an ExitPlanMode request; replies with the behavior it received
//   "waitstop" -> a Write permission request; an interrupt cancels it (control_cancel_request)
//   "crash"    -> a few deltas, a line on stderr, then exit 3 mid-turn
//   "signout"  -> a result in the CLI's not-logged-in wording
//   anything else -> the fixture's "ok" turn, with malformed lines mixed in
// Control requests: `initialize` answers commands, models and the mode plus fields Omnod must drop
// (`account`, `stored_login_organization_uuid`); `set_permission_mode` and `set_model` answer like the
// real CLI (errors for an unknown mode or model, or for the mode in FAKE_CLAUDE_REFUSE_MODE), and each
// turn's `system init` reports the current model and mode.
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
const fixtureInit = fixture.find(m => m.type === 'control_response')
const MODELS = [
  { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)', description: 'Opus 5.5', supportsEffort: true },
  { value: 'haiku', resolvedModel: 'claude-haiku-5-5', displayName: 'Haiku 5.5', description: 'Fastest' },
  { value: 'broken', resolvedModel: 'claude-broken', displayName: 'Broken', description: 'Always refused' },
]
const MODES = ['acceptEdits', 'auto', 'bypassPermissions', 'default', 'dontAsk', 'plan']
const modeArg = args.indexOf('--permission-mode')
let mode = modeArg >= 0 ? args[modeArg + 1] : 'default'
let model = 'claude-opus-5-5'
const initResp = {
  type: 'control_response',
  response: {
    subtype: 'success', request_id: 'init',
    response: {
      commands: [
        { name: 'review', description: 'Review a pull request', argumentHint: '<pr>', builtin: true },
        { name: 'compact', description: 'Clear history but keep a summary', argumentHint: '', builtin: true },
        { name: 'cost', description: 'Show the session cost', argumentHint: '' },
      ],
      agents: [{ name: 'x' }],
      models: MODELS,
      account: { email: 'secret@example.com', organization: 'Secret Org', subscriptionType: 'max' },
      stored_login_organization_uuid: 'org-uuid-secret',
      pid: process.pid,
      current_permission_mode: mode,
    },
  },
}
let interrupted = null
const turns = []
let cur = []
for (const m of fixture) {
  if (m === fixtureInit) continue
  cur.push(m)
  if (m.type === 'result') { turns.push(cur); cur = [] }
}
const [writeTurn, denyTurn, stopTurn, okTurn] = turns
const out = m => process.stdout.write((typeof m === 'string' ? m : JSON.stringify(m)) + '\n')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const fix = (m) => {
  const o = JSON.parse(JSON.stringify(m).replaceAll('/home/user/project', process.cwd()))
  if (o.type === 'system' && o.subtype === 'init') { o.model = model; o.permissionMode = mode }
  return o
}
const control = (m) => {
  const id = m.request_id
  const r = m.request || {}
  const ok = response => out({ type: 'control_response', response: { subtype: 'success', request_id: id, response } })
  const err = error => out({ type: 'control_response', response: { subtype: 'error', request_id: id, error } })
  switch (r.subtype) {
    case 'initialize': return out(initResp)
    case 'set_permission_mode':
      if (!MODES.includes(r.mode) || r.mode === process.env.FAKE_CLAUDE_REFUSE_MODE) return err(`Cannot set permission mode: ${r.mode}`)
      mode = r.mode
      ok({ mode })
      return out({ type: 'system', subtype: 'status', status: null, permissionMode: mode })
    case 'set_model': {
      const found = MODELS.find(x => x.value === r.model)
      if (!found || found.value === 'broken') return err(`Model '${r.model}' not found`)
      model = found.resolvedModel
      return ok({ model })
    }
    case 'interrupt':
      ok({ still_queued: [] })
      if (interrupted) { const w = interrupted; interrupted = null; w() }
      return
  }
}

const waiting = new Map()
const lines = createInterface({ input: process.stdin })
const queue = []
let wake = null
lines.on('line', (l) => {
  let m
  try { m = JSON.parse(l) } catch { return }
  if (m.type === 'control_request') return control(m)
  if (m.type === 'control_response') {
    const w = waiting.get(m.response?.request_id)
    if (w) { waiting.delete(m.response.request_id); w(m.response.response) }
    return
  }
  if (m.type === 'user') {
    const c = m.message.content
    if (process.env.FAKE_CLAUDE_USER_OUT) writeFileSync(process.env.FAKE_CLAUDE_USER_OUT, JSON.stringify(c))
    // The script is picked by the prompt's own text, never by attached file contents.
    queue.push(Array.isArray(c) ? c[0]?.text : c)
    if (wake) { const w = wake; wake = null; w() }
  }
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

const startText = () => out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, parent_tool_use_id: null })
const delta = text => out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, parent_tool_use_id: null })
const initLine = () => out(fix({ type: 'system', subtype: 'init', cwd: process.cwd(), session_id: 'fake-session' }))
const stoppedResult = () => out({ type: 'result', subtype: 'error_during_execution', is_error: true, result: null })

async function runLong() {
  initLine()
  startText()
  let stop = false
  const was = new Promise((r) => { interrupted = r }).then(() => { stop = true })
  for (let i = 0; i < 2000 && !stop; i++) { delta(`word${i} `); await sleep(10) }
  await was
  delta('late ')
  delta('deltas')
  stoppedResult()
}

async function runWaitStop() {
  initLine()
  const id = 'perm-' + Date.now()
  out({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: 'Write', display_name: 'Write', input: { file_path: join(process.cwd(), 'never.txt'), content: 'x' }, tool_use_id: 'toolu_w' } })
  const answered = ask(id).then(() => 'answered')
  const stopped = new Promise((r) => { interrupted = r }).then(() => 'stopped')
  if (await Promise.race([answered, stopped]) === 'stopped') {
    waiting.delete(id)
    out({ type: 'control_cancel_request', request_id: id })
    stoppedResult()
  } else {
    interrupted = null
    out({ type: 'result', subtype: 'success', is_error: false, result: 'done' })
  }
}

async function runPlan() {
  initLine()
  const id = 'plan-' + Date.now()
  out({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: 'ExitPlanMode', display_name: 'ExitPlanMode', input: { plan: '1. Add a header\n2. Make it sticky' }, tool_use_id: 'toolu_p' } })
  const ans = await ask(id)
  out({ type: 'result', subtype: 'success', is_error: false, result: 'plan ' + ans.behavior })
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
  else if (/waitstop/i.test(text)) await runWaitStop()
  else if (/^plan/i.test(text)) await runPlan()
  else if (/long/i.test(text)) await runLong()
  else if (/stop/i.test(text)) await replay(stopTurn)
  else if (/signout/i.test(text)) await runSignout()
  else await runOk()
}
