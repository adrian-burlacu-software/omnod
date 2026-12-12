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
//   "bash"     -> a 5-line Bash tool_use, its tool_result after FAKE_CLAUDE_TOOL_MS (default 300 ms),
//                 then an "ok" reply ("bash-error": the result is an error; "bash-never": no result)
//   "noconv"   -> a reply mentioning "No conversation found" ("noconv-error": a failed turn naming it)
//   "/clear"   -> a new session id from then on, then the "ok" turn
//   anything else -> the fixture's "ok" turn, with malformed lines mixed in
// Control requests: `initialize` answers commands, models and the mode plus fields Omnod must drop
// (`account`, `stored_login_organization_uuid`); `set_permission_mode` and `set_model` answer like the
// real CLI (errors for an unknown mode or model, or for the mode in FAKE_CLAUDE_REFUSE_MODE), and each
// turn's `system init` reports the current model and mode.
// Sessions: each run gets a fresh id (reported in every `system init`), saved with its first prompt
// in FAKE_CLAUDE_SESSIONS (a folder; default under the temp dir). `--resume <id>` with a known id
// keeps that id, replays nothing, and answers prompts about "before" with the first prompt
// ("banana"); an unknown id prints the real CLI's "No conversation found" text and result, then
// exits 1 (as Claude Code 2.1.345 does, at startup). `--model <value>` starts on that model.
// `auth status --json` prints FAKE_CLAUDE_LOGGED_IN (default true) plus fields Omnod must drop.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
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

const SESSIONS = process.env.FAKE_CLAUDE_SESSIONS || join(tmpdir(), 'omnod-fake-claude-sessions')
const resumeArg = args.indexOf('--resume')
const resumeId = resumeArg >= 0 ? args[resumeArg + 1] : null
const sessionFile = id => join(SESSIONS, String(id).replace(/[^A-Za-z0-9_-]/g, '_') + '.json')
if (resumeId && !existsSync(sessionFile(resumeId))) {
  process.stdout.write(`No conversation found with session ID: ${resumeId}\n`)
  process.stdout.write(JSON.stringify({ type: 'result', subtype: 'error_during_execution', duration_ms: 0, is_error: true, num_turns: 0, session_id: resumeId, errors: [`No conversation found with session ID: ${resumeId}`] }) + '\n')
  process.exit(1)
}
let sessionId = resumeId || randomUUID()
const firstPrompt = resumeId ? JSON.parse(readFileSync(sessionFile(resumeId), 'utf8')).first : null
let saved = !!resumeId
function remember(text) {
  if (saved) return
  saved = true
  mkdirSync(SESSIONS, { recursive: true })
  writeFileSync(sessionFile(sessionId), JSON.stringify({ first: text }))
}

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
const modelArg = args.indexOf('--model')
let model = modelArg >= 0 ? (MODELS.find(x => x.value === args[modelArg + 1])?.resolvedModel ?? args[modelArg + 1]) : 'claude-opus-5-5'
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
  if (o.session_id) o.session_id = sessionId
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
const initLine = () => out(fix({ type: 'system', subtype: 'init', cwd: process.cwd(), session_id: sessionId }))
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

// A reply that merely mentions the phrase, or a failed turn naming it in `errors`: never "gone".
async function runNoConv(text) {
  initLine()
  const said = 'The CLI prints "No conversation found with session ID" for a missing session.'
  out({ type: 'assistant', message: { content: [{ type: 'text', text: said }] }, parent_tool_use_id: null })
  if (text === 'noconv-error') out({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['No conversation found with session ID: x'] })
  else out({ type: 'result', subtype: 'success', is_error: false, result: said })
}

async function runRecall() {
  initLine()
  startText()
  delta('You asked: ')
  delta(firstPrompt)
  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'You asked: ' + firstPrompt }] }, parent_tool_use_id: null })
  out({ type: 'result', subtype: 'success', is_error: false, result: 'You asked: ' + firstPrompt, session_id: sessionId })
}

async function runBash(text) {
  initLine()
  const id = 'toolu_bash_' + Date.now()
  const command = 'set -e\ncd src\nls -la\necho done\nexit 0'
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command, description: 'List src' } }] }, parent_tool_use_id: null })
  await sleep(Number(process.env.FAKE_CLAUDE_TOOL_MS ?? 300))
  if (text !== 'bash-never') {
    const result = text === 'bash-error'
      ? { type: 'tool_result', tool_use_id: id, is_error: true, content: 'Exit code 2\nls: cannot access: No such file' }
      : { type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: 'total 0\na.ts\nb.ts\ndone' }] }
    out({ type: 'user', message: { role: 'user', content: [result] }, parent_tool_use_id: null })
  }
  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] }, parent_tool_use_id: null })
  out({ type: 'result', subtype: 'success', is_error: false, result: 'ok' })
}

async function runOk() {
  out('this is not json')
  out('{"type": broken')
  await replay(okTurn)
}

for (;;) {
  if (!queue.length) await new Promise(r => { wake = r })
  const text = String(queue.shift())
  if (text === '/clear') { sessionId = randomUUID(); saved = false }
  remember(text)
  if (/^noconv/.test(text)) await runNoConv(text)
  else if (firstPrompt !== null && /before|earlier/i.test(text)) await runRecall()
  else if (/crash/i.test(text)) await runCrash()
  else if (/question/i.test(text)) await runQuestion()
  else if (/write/i.test(text)) await runWrite()
  else if (/waitstop/i.test(text)) await runWaitStop()
  else if (/^plan/i.test(text)) await runPlan()
  else if (/long/i.test(text)) await runLong()
  else if (/stop/i.test(text)) await replay(stopTurn)
  else if (/signout/i.test(text)) await runSignout()
  else if (/^bash/.test(text)) await runBash(text)
  else await runOk()
}
