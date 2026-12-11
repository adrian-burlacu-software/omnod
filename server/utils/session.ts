// One Claude Code process in stream-json mode over plain pipes (no pty), and its transcript.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { createInterface } from 'node:readline'
import { basename } from 'node:path'
import { normalize, parseLine, type AgentCommand, type AgentModel, type Question, type UiEvent } from './normalize'

/** The spike's arguments plus the starting mode (E01-REQ-11); no model, settings or tool overrides. */
export const CLAUDE_ARGS = [
  '-p', '--input-format', 'stream-json', '--output-format', 'stream-json',
  '--verbose', '--include-partial-messages', '--permission-prompt-tool', 'stdio',
  '--permission-mode', 'auto',
]

/** The modes offered, in order. Never bypassPermissions or dontAsk. */
export const MODES = ['auto', 'default', 'acceptEdits', 'plan'] as const
export type Mode = typeof MODES[number]

/** A prompt attachment: a project file already read and checked (see attach.ts). */
export interface Attachment { path: string, text: string }

/** What the agent pop-over shows. */
export interface SessionInfo {
  /** The mode the CLI reports (may be one Omnod does not offer). */
  mode: string
  /** The model value picked in Omnod, or null while the CLI runs the one it started with. */
  model: string | null
  /** The model id the CLI reports it is using. */
  activeModel: string | null
  allowAll: boolean
  commands: AgentCommand[]
  models: AgentModel[]
}

export type Item =
  | { k: 'user', id: number, text: string, files?: string[] }
  | { k: 'agent', id: number, text: string }
  | { k: 'step', id: number, text: string }
  | { k: 'note', id: number, text: string, tone?: 'error' }
  | { k: 'stopped', id: number }
  | { k: 'error', id: number, title: string, detail: string }
  | { k: 'ended', id: number }

export type Card =
  /** `plan` is set for ExitPlanMode: Claude has a plan and wants to start (always a card). */
  | { id: string, kind: 'permission', tool: string, summary: string, plan?: string }
  | { id: string, kind: 'question', questions: Question[] }

/** Messages the session emits on 'wire'; the WebSocket relays them unchanged. */
export type Wire =
  | { t: 'item', item: Item }
  | { t: 'delta', id: number, text: string }
  | { t: 'patch', id: number, text: string }
  | { t: 'card', card: Card }
  | { t: 'card_done', id: string }
  | { t: 'busy', busy: boolean }
  | { t: 'signed_out' }
  | { t: 'ended', ended: boolean }
  | { t: 'info', info: SessionInfo }
  | { t: 'note', text: string }

/**
 * How an AskUserQuestion answer goes back. 'allow' sends the answers in updatedInput (checked live
 * against Claude Code 2.1.345: the agent receives them); 'deny' is the spike-proven fallback.
 */
export const QUESTION_ANSWER_MODE: 'allow' | 'deny' = 'allow'

let nextId = 1
const newId = () => nextId++
const stripAnsi = (s: string) => s.replace(/\x1B\[[0-9;?]*[ -/]*[@-~]/g, '')

export interface SessionOptions {
  cwd: string
  bin: string
  /** Earlier items to keep showing after Start again. */
  transcript?: Item[]
  args?: string[]
}

export class ClaudeSession extends EventEmitter {
  readonly cwd: string
  readonly name: string
  readonly bin: string
  readonly items: Item[]
  private args: string[]
  private proc: ChildProcessWithoutNullStreams | null = null
  private pending = new Map<string, { card: Card, input: Record<string, unknown> }>()
  private turns = 0
  private currentText: number | null = null
  private stopping = false
  private interrupting = false
  private interrupts = 0
  private controls = 0
  /** Control requests sent and not yet answered, by request id. */
  private inflight = new Map<string, { kind: 'mode' | 'model', value: string }>()
  /** Started with `--permission-mode auto`; replaced by what the CLI reports. */
  mode = 'auto'
  model: string | null = null
  activeModel: string | null = null
  commands: AgentCommand[] = []
  models: AgentModel[] = []
  /** INV-2: off for every new session, including Start again. */
  allowAll = false
  alive = false
  ended = false
  lastStderr = ''
  lastError = ''
  pid: number | undefined

  constructor(opts: SessionOptions) {
    super()
    this.cwd = opts.cwd
    this.name = basename(opts.cwd) || opts.cwd
    this.bin = opts.bin
    this.items = opts.transcript ? [...opts.transcript] : []
    this.args = opts.args ?? CLAUDE_ARGS
  }

  get busy() { return this.turns > 0 }
  get cards(): Card[] { return [...this.pending.values()].map(p => p.card) }

  info(): SessionInfo {
    return { mode: this.mode, model: this.model, activeModel: this.activeModel, allowAll: this.allowAll, commands: this.commands, models: this.models }
  }

  snapshot() {
    return { items: this.items, cards: this.cards, busy: this.busy, ended: this.ended, info: this.info() }
  }

  private emitInfo() { this.emitWire({ t: 'info', info: this.info() }) }
  private note(text: string) { this.emitWire({ t: 'note', text }) }

  private control(kind: 'mode' | 'model', request: Record<string, unknown>, value: string): boolean {
    const id = `${kind}-${++this.controls}`
    if (!this.send({ type: 'control_request', request_id: id, request })) return false
    this.inflight.set(id, { kind, value })
    return true
  }

  /** E01-REQ-12: the mode changes once the CLI confirms it. */
  setMode(mode: unknown): boolean {
    if (typeof mode !== 'string' || !(MODES as readonly string[]).includes(mode)) return false
    return this.control('mode', { subtype: 'set_permission_mode', mode }, mode)
  }

  /** E01-REQ-13: only a value from the agent's own model list. */
  setModel(model: unknown): boolean {
    if (typeof model !== 'string' || !this.models.some(m => m.value === model)) return false
    return this.control('model', { subtype: 'set_model', model }, model)
  }

  /** INV-2: only can_use_tool permission requests are auto-allowed; questions always ask. */
  setAllowAll(on: boolean) {
    if (this.allowAll === !!on) return
    this.allowAll = !!on
    this.emitInfo()
  }

  start() {
    // INV-6: the environment is inherited unchanged; no key is ever set.
    const proc = spawn(this.bin, this.args, { cwd: this.cwd, env: process.env, stdio: ['pipe', 'pipe', 'pipe'] })
    this.proc = proc
    this.pid = proc.pid
    this.alive = true
    this.ended = false
    proc.stdin.on('error', () => { /* EPIPE after exit: the exit handler reports it */ })
    proc.stderr.setEncoding('utf8')
    let errBuf = ''
    proc.stderr.on('data', (d: string) => {
      errBuf = (errBuf + d).slice(-4096)
      const lines = errBuf.split('\n').map(l => stripAnsi(l).trim()).filter(Boolean)
      const last = lines.at(-1)
      if (last) this.lastStderr = last.slice(0, 300)
    })
    const rl = createInterface({ input: proc.stdout })
    rl.on('line', (line) => {
      const msg = parseLine(line)
      if (msg === null) return
      for (const ev of normalize(msg)) this.apply(ev)
    })
    let exited = false
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      if (exited) return
      exited = true
      this.handleExit(code, signal)
    }
    proc.on('error', (err) => {
      this.lastStderr = err.message
      onExit(null, null)
    })
    // 'close' fires after stdout is drained, so late lines are applied before the error card.
    proc.on('close', onExit)
    this.send({ type: 'control_request', request_id: 'init', request: { subtype: 'initialize' } })
  }

  /** Stops the process on purpose (no error card). */
  stop() {
    this.stopping = true
    if (this.proc && this.alive) this.proc.kill('SIGTERM')
  }

  private send(obj: unknown) {
    if (!this.proc || !this.alive || this.proc.stdin.destroyed) return false
    this.proc.stdin.write(JSON.stringify(obj) + '\n')
    return true
  }

  private emitWire(w: Wire) { this.emit('wire', w) }

  private push(item: Item) {
    this.items.push(item)
    this.emitWire({ t: 'item', item })
    return item
  }

  /**
   * Sends a turn. Slash commands go unchanged as the text. Attachments follow the text as one
   * `<file path="…">` text block each; the stream shows only their names.
   */
  prompt(text: string, attachments: Attachment[] = []): boolean {
    const t = text.trim()
    if (!t || !this.alive) return false
    this.currentText = null
    this.lastError = ''
    this.lastStderr = ''
    const content = attachments.length
      ? [{ type: 'text', text: t }, ...attachments.map(a => ({ type: 'text', text: `<file path="${a.path.replace(/"/g, '&quot;')}">\n${a.text}\n</file>` }))]
      : t
    const item: Item = { k: 'user', id: newId(), text: t }
    if (attachments.length) item.files = attachments.map(a => a.path)
    this.push(item)
    if (!this.send({ type: 'user', message: { role: 'user', content } })) return false
    this.turns++
    this.emitWire({ t: 'busy', busy: true })
    return true
  }

  /** E01-REQ-14: stops the running turn. Its result shows as a quiet `stopped` line. */
  interrupt(): boolean {
    if (!this.busy) return false
    if (!this.send({ type: 'control_request', request_id: `stop-${++this.interrupts}`, request: { subtype: 'interrupt' } })) return false
    this.interrupting = true
    return true
  }

  private respond(requestId: string, response: Record<string, unknown>) {
    this.send({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } })
  }

  private take(id: string, kind: Card['kind']) {
    const p = this.pending.get(id)
    if (!p || p.card.kind !== kind) return null
    this.pending.delete(id)
    this.emitWire({ t: 'card_done', id })
    return p
  }

  /** INV-1: only a tap gets here. */
  answerPermission(id: string, allow: boolean): boolean {
    const p = this.take(id, 'permission')
    if (!p) return false
    const card = p.card as Extract<Card, { kind: 'permission' }>
    if (allow) this.respond(id, { behavior: 'allow', updatedInput: p.input })
    else this.respond(id, { behavior: 'deny', message: 'The user denied this.' })
    const what = card.summary ? `${card.tool} ${card.summary}` : card.tool
    this.push({ k: 'step', id: newId(), text: `${allow ? 'allowed' : 'denied'}: ${what}` })
    return true
  }

  answerQuestion(id: string, answers: Record<string, string>): boolean {
    const p = this.take(id, 'question')
    if (!p) return false
    const card = p.card as Extract<Card, { kind: 'question' }>
    const clean: Record<string, string> = {}
    for (const q of card.questions) {
      const a = answers?.[q.question]
      if (typeof a === 'string' && a.trim()) clean[q.question] = a.trim().slice(0, 4000)
    }
    if (QUESTION_ANSWER_MODE === 'allow') {
      this.respond(id, { behavior: 'allow', updatedInput: { ...p.input, answers: clean } })
    } else {
      const said = Object.entries(clean).map(([q, a]) => `${q} ${a}`).join('\n')
      this.respond(id, { behavior: 'deny', message: `The user answered: ${said || '(no answer)'}` })
    }
    const said = Object.values(clean).join('; ')
    this.push({ k: 'step', id: newId(), text: `answered: ${said || '(no answer)'}` })
    return true
  }

  private agentItem(): Extract<Item, { k: 'agent' }> | null {
    if (this.currentText === null) return null
    const it = this.items.find(i => i.id === this.currentText)
    return it && it.k === 'agent' ? it : null
  }

  private apply(ev: UiEvent) {
    switch (ev.type) {
      case 'text_start':
        this.currentText = this.push({ k: 'agent', id: newId(), text: '' }).id
        break
      case 'delta': {
        let it = this.agentItem()
        if (!it) {
          it = this.push({ k: 'agent', id: newId(), text: '' }) as Extract<Item, { k: 'agent' }>
          this.currentText = it.id
        }
        it.text += ev.text
        this.emitWire({ t: 'delta', id: it.id, text: ev.text })
        break
      }
      case 'text': {
        const it = this.agentItem()
        if (it) {
          if (it.text !== ev.text) {
            it.text = ev.text
            this.emitWire({ t: 'patch', id: it.id, text: ev.text })
          }
        } else if (ev.text) {
          this.push({ k: 'agent', id: newId(), text: ev.text })
        }
        this.currentText = null
        break
      }
      case 'tool':
        this.currentText = null
        this.push({ k: 'step', id: newId(), text: ev.step })
        break
      case 'permission': {
        const isPlan = ev.toolName === 'ExitPlanMode'
        // INV-2: allow all answers tool requests only. Approving a plan is not one: it always asks.
        if (this.allowAll && !isPlan) {
          // INV-2: allowed without a card, and it leaves a step line.
          this.respond(ev.requestId, { behavior: 'allow', updatedInput: ev.input })
          this.push({ k: 'step', id: newId(), text: `allowed: ${ev.summary ? `${ev.tool} ${ev.summary}` : ev.tool}` })
          break
        }
        const card: Card = { id: ev.requestId, kind: 'permission', tool: ev.tool, summary: ev.summary }
        if (isPlan) card.plan = (typeof ev.input.plan === 'string' ? ev.input.plan : '').slice(0, 20000)
        this.pending.set(ev.requestId, { card, input: ev.input })
        this.emitWire({ t: 'card', card })
        break
      }
      case 'question': {
        const card: Card = { id: ev.requestId, kind: 'question', questions: ev.questions }
        this.pending.set(ev.requestId, { card, input: ev.input })
        this.emitWire({ t: 'card', card })
        break
      }
      case 'unsupported_request':
        this.send({ type: 'control_response', response: { subtype: 'error', request_id: ev.requestId, error: 'Not supported by Omnod' } })
        break
      case 'signed_out':
        this.emitWire({ t: 'signed_out' })
        break
      case 'result':
        this.currentText = null
        if (this.turns > 0) this.turns--
        if (ev.outcome === 'stopped' && this.interrupting) {
          // Nothing waits once the stopped turn is over: drop any card it left.
          if (this.turns === 0) for (const id of [...this.pending.keys()]) { this.pending.delete(id); this.emitWire({ t: 'card_done', id }) }
          this.push({ k: 'stopped', id: newId() })
        }
        else if (ev.outcome !== 'ok') {
          this.lastError = (ev.message || 'The turn ended with an error.').slice(0, 500)
          this.push({ k: 'note', id: newId(), text: this.lastError, tone: 'error' })
        }
        this.interrupting = false
        this.emitWire({ t: 'busy', busy: this.busy })
        break
      case 'init':
        if (ev.model && ev.model !== this.activeModel) { this.activeModel = ev.model; this.emitInfo() }
        if (ev.mode && ev.mode !== this.mode) { this.mode = ev.mode; this.emitInfo() }
        break
      case 'mode':
        if (ev.mode !== this.mode) { this.mode = ev.mode; this.emitInfo() }
        break
      case 'init_info':
        this.commands = ev.commands
        this.models = ev.models
        if (ev.mode) this.mode = ev.mode
        this.emitInfo()
        break
      case 'control_result': {
        const c = this.inflight.get(ev.requestId)
        if (!c) break
        this.inflight.delete(ev.requestId)
        if (!ev.ok) {
          const what = c.kind === 'mode' ? 'mode' : 'model'
          this.note(`Claude kept its ${what}: ${ev.error || 'the change was refused.'}`)
          break
        }
        if (c.kind === 'mode') this.mode = ev.value || c.value
        else { this.model = c.value; if (ev.value) this.activeModel = ev.value }
        this.emitInfo()
        break
      }
      case 'cancel': {
        // The CLI withdrew a request (for example after a stop): the card goes, the agent no longer waits.
        const p = this.pending.get(ev.requestId)
        if (p) {
          this.pending.delete(ev.requestId)
          this.emitWire({ t: 'card_done', id: ev.requestId })
        }
        break
      }
    }
  }

  private handleExit(code: number | null, signal: NodeJS.Signals | null) {
    const wasWorking = this.turns > 0 || this.pending.size > 0
    this.alive = false
    this.ended = true
    this.currentText = null
    for (const id of [...this.pending.keys()]) {
      this.pending.delete(id)
      this.emitWire({ t: 'card_done', id })
    }
    this.turns = 0
    this.inflight.clear()
    if (!this.stopping) {
      if (wasWorking) {
        const detail = this.lastStderr || this.lastError || (signal ? `Claude Code was stopped (${signal}).` : `Claude Code exited with code ${code}.`)
        this.push({ k: 'error', id: newId(), title: 'Session ended', detail })
      } else {
        this.push({ k: 'ended', id: newId() })
      }
    }
    this.emitWire({ t: 'busy', busy: false })
    this.emitWire({ t: 'ended', ended: true })
    this.emit('exit', code, signal)
  }
}
