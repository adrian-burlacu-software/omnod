// One Claude Code process in stream-json mode over plain pipes (no pty), and its transcript.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { createInterface } from 'node:readline'
import { basename } from 'node:path'
import { normalize, parseLine, type Question, type UiEvent } from './normalize'

/** The spike's arguments; no model, settings or tool overrides. */
export const CLAUDE_ARGS = [
  '-p', '--input-format', 'stream-json', '--output-format', 'stream-json',
  '--verbose', '--include-partial-messages', '--permission-prompt-tool', 'stdio',
]

export type Item =
  | { k: 'user', id: number, text: string }
  | { k: 'agent', id: number, text: string }
  | { k: 'step', id: number, text: string }
  | { k: 'note', id: number, text: string, tone?: 'error' }
  | { k: 'stopped', id: number }
  | { k: 'error', id: number, title: string, detail: string }
  | { k: 'ended', id: number }

export type Card =
  | { id: string, kind: 'permission', tool: string, summary: string }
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

  snapshot() {
    return { items: this.items, cards: this.cards, busy: this.busy, ended: this.ended }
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

  prompt(text: string): boolean {
    const t = text.trim()
    if (!t || !this.alive) return false
    this.currentText = null
    this.lastError = ''
    this.lastStderr = ''
    this.push({ k: 'user', id: newId(), text: t })
    if (!this.send({ type: 'user', message: { role: 'user', content: t } })) return false
    this.turns++
    this.emitWire({ t: 'busy', busy: true })
    return true
  }

  /** Stops the running turn (server only; story 1.2 wires the stop button). Its result shows as `stopped`. */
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
        const card: Card = { id: ev.requestId, kind: 'permission', tool: ev.tool, summary: ev.summary }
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
        if (ev.outcome === 'stopped' && this.interrupting) this.push({ k: 'stopped', id: newId() })
        else if (ev.outcome !== 'ok') {
          this.lastError = (ev.message || 'The turn ended with an error.').slice(0, 500)
          this.push({ k: 'note', id: newId(), text: this.lastError, tone: 'error' })
        }
        this.interrupting = false
        this.emitWire({ t: 'busy', busy: this.busy })
        break
      case 'init':
        break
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
