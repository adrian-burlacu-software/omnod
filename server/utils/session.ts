// One Claude Code process in stream-json mode over plain pipes (no pty), and its transcript.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { createInterface } from 'node:readline'
import { basename } from 'node:path'
import { pathInside, vetSnapshot, type ChangeSnapshot } from './git'
import { capToolText, normalize, parseLine, type AgentCommand, type AgentModel, type Question, type UiEvent } from './normalize'

/** The spike's arguments plus the starting mode (E01-REQ-11); no model, settings or tool overrides. */
export const CLAUDE_ARGS = [
  '-p', '--input-format', 'stream-json', '--output-format', 'stream-json',
  '--verbose', '--include-partial-messages', '--permission-prompt-tool', 'stdio',
  '--permission-mode', 'auto',
]

/** The modes offered, in order. Never bypassPermissions or dontAsk. */
export const MODES = ['auto', 'default', 'acceptEdits', 'plan'] as const
export type Mode = typeof MODES[number]
/** A model value safe to pass as an argument: never one that starts with '-'. */
export const validModel = (m: unknown): m is string => typeof m === 'string' && m.length <= 100 && /^[A-Za-z0-9][\w.:\[\]-]*$/.test(m)
export const isMode = (m: unknown): m is Mode => typeof m === 'string' && (MODES as readonly string[]).includes(m)

/**
 * The spawn arguments: CLAUDE_ARGS with the starting mode (a saved one of the four offered, else
 * auto), the saved model if any, and `--resume <id>` for a session picked from the list (E01-REQ-18).
 * Never `--continue` or `--fork-session`.
 */
export function claudeArgs(o: { mode?: string, model?: string | null, resumeId?: string } = {}): string[] {
  const args = [...CLAUDE_ARGS]
  if (isMode(o.mode)) args[args.length - 1] = o.mode
  if (o.model && validModel(o.model)) args.push('--model', o.model)
  if (o.resumeId) args.push('--resume', o.resumeId)
  return args
}

/**
 * How long the user's saves must be quiet, mid-turn, before the agent hears about them (the user,
 * 2026-12-12: about 10 s).
 */
export const HAND_EDIT_QUIET_MS = 10_000

/** The note naming hand-edited files; `working`: sent into a running turn. */
export function handEditNote(paths: string[], working: boolean): string {
  const list = paths.join(', ')
  return working
    ? `[Omnod] While you were working, the user edited these files by hand and saved them: ${list}. Read them again before changing them.`
    : `[Omnod] Since your last turn, the user edited these files by hand and saved them: ${list}. Read them again before changing them.`
}

/** A prompt attachment: a project file already read and checked (see attach.ts). */
export interface Attachment { path: string, text: string }

/** What the agent pop-over shows. */
/** A changed file's counts, as the Changes list has them. */
export interface ChangeCounts { add: number, del: number, binary?: boolean, added?: boolean }

export interface SessionInfo {
  /** The mode the CLI reports (may be one Omnod does not offer). */
  mode: string
  /** The model value picked in Omnod, or null while the CLI runs the one it started with. */
  model: string | null
  /** The model id the CLI reports it is using. */
  activeModel: string | null
  allowAll: boolean
  /** a resumed session the agent has not answered yet: prompts wait */
  starting: boolean
  commands: AgentCommand[]
  models: AgentModel[]
}

/**
 * A tool step's whole call: its input as readable text and, once its result came, the output
 * (capped, `cut` when it was). `running` while the result is awaited; never saved.
 */
export interface StepTool { name: string, input: string, output?: string, error?: true, cut?: true, running?: true }

export type Item =
  | { k: 'user', id: number, text: string, files?: string[] }
  | { k: 'agent', id: number, text: string }
  | { k: 'step', id: number, text: string, tool?: StepTool }
  | { k: 'note', id: number, text: string, tone?: 'error' }
  | { k: 'stopped', id: number }
  | { k: 'error', id: number, title: string, detail: string }
  | { k: 'ended', id: number }
  /**
   * A change card: one per changed file per turn (between turns, one per burst of edits). `live` while the turn that made it runs (the
   * phone shows the Changes list's counts); at that turn's end `add`/`del` are frozen into it and it
   * never changes again (the user, 2026-12-11). `at`: the git objects of that moment (story 2.4),
   * so tapping the card shows the diff its counts describe; absent on older cards and outside git.
   */
  | { k: 'change', id: number, path: string, add?: number, del?: number, binary?: true, added?: true, live?: true, at?: ChangeSnapshot }

export type Card =
  /** `plan` is set for ExitPlanMode: Claude has a plan and wants to start (always a card). */
  | { id: string, kind: 'permission', tool: string, summary: string, plan?: string }
  | { id: string, kind: 'question', questions: Question[] }

/** Messages the session emits on 'wire'; the WebSocket relays them unchanged. */
export type Wire =
  | { t: 'item', item: Item }
  | { t: 'delta', id: number, text: string }
  | { t: 'patch', id: number, text: string }
  /** A tool step's result arrived (`output` set), or never will (no `output`: it stops running). */
  | { t: 'step_out', id: number, output?: string, error?: true, cut?: true }
  | { t: 'card', card: Card }
  | { t: 'card_done', id: string }
  | { t: 'busy', busy: boolean }
  | { t: 'signed_out' }
  | { t: 'ended', ended: boolean }
  | { t: 'info', info: SessionInfo }
  | { t: 'note', text: string }
  /** A live change card's counts, frozen at its turn's end, with that moment's objects (story 2.4). */
  | { t: 'freeze', id: number, add: number, del: number, binary?: true, added?: true, at?: ChangeSnapshot }

/**
 * How an AskUserQuestion answer goes back. 'allow' sends the answers in updatedInput (checked live
 * against Claude Code 2.1.345: the agent receives them); 'deny' is the spike-proven fallback.
 */
export const QUESTION_ANSWER_MODE: 'allow' | 'deny' = 'allow'

let nextId = 1
export const newId = () => nextId++

/**
 * Items from a saved transcript, vetted kind by kind and given fresh ids so they never clash with
 * live ones. `ended` lines are not kept.
 */
export function restoreItems(raw: readonly Record<string, unknown>[]): Item[] {
  const str = (v: unknown, max = 200_000) => (typeof v === 'string' ? v.slice(0, max) : '')
  const out: Item[] = []
  for (const r of raw) {
    const id = newId()
    switch (r.k) {
      case 'user': {
        const it: Item = { k: 'user', id, text: str(r.text) }
        if (Array.isArray(r.files)) it.files = r.files.filter((f): f is string => typeof f === 'string').slice(0, 10).map(f => f.slice(0, 500))
        out.push(it)
        break
      }
      case 'agent': out.push({ k: r.k, id, text: str(r.text) }); break
      case 'step': {
        const it: Item = { k: 'step', id, text: str(r.text) }
        const tool = vetStepTool(r.tool)
        if (tool) it.tool = tool
        out.push(it)
        break
      }
      case 'note': out.push(r.tone === 'error' ? { k: 'note', id, text: str(r.text), tone: 'error' } : { k: 'note', id, text: str(r.text) }); break
      case 'stopped': out.push({ k: 'stopped', id }); break
      case 'error': out.push({ k: 'error', id, title: str(r.title, 200), detail: str(r.detail, 2000) }); break
      case 'change': {
        if (typeof r.path !== 'string' || r.path.length > 4096 || !pathInside(r.path)) break
        const it: Item = { k: 'change', id, path: r.path }
        // Frozen counts are kept; a card saved while live (a crash mid-turn) shows its name only.
        const count = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e9
        if (count(r.add) && count(r.del)) { it.add = r.add as number; it.del = r.del as number }
        if (r.binary === true) it.binary = true
        if (r.added === true) it.added = true
        const at = it.add !== undefined ? vetSnapshot(r.at) : null
        if (at) it.at = at
        out.push(it)
        break
      }
    }
  }
  return out
}
/** A saved step's details, vetted and capped; older transcripts have none (folded-only steps). */
export function vetStepTool(raw: unknown): StepTool | null {
  if (!raw || typeof raw !== 'object') return null
  const t = raw as Record<string, unknown>
  if (typeof t.name !== 'string' || typeof t.input !== 'string') return null
  // A capped input ends in `…` past the cap: capping it again keeps it so.
  const i = capToolText(t.input)
  const tool: StepTool = { name: t.name.slice(0, 100), input: i.cut ? i.text + '\n…' : i.text }
  if (typeof t.output === 'string') {
    const o = capToolText(t.output)
    tool.output = o.text
    if (t.error === true) tool.error = true
    if (t.cut === true || o.cut) tool.cut = true
  }
  return tool
}

const stripAnsi = (s: string) => s.replace(/\x1B\[[0-9;?]*[ -/]*[@-~]/g, '')

export interface SessionOptions {
  cwd: string
  bin: string
  /** Earlier items to keep showing: after Start again, or a resumed session's saved chat. */
  transcript?: Item[]
  args?: string[]
  /** Resume this session (`--resume <id>`); its transcript is its own. */
  resumeId?: string
  /** Starting mode (one of MODES; anything else means auto) and model (none: the CLI's default). */
  mode?: string
  model?: string | null
}

export class ClaudeSession extends EventEmitter {
  readonly cwd: string
  readonly name: string
  readonly bin: string
  readonly items: Item[]
  /** Items from this index on belong to this session (earlier ones are a previous session's). */
  /** Changes when the agent starts a new session id mid-run (for example after /clear). */
  ownFrom: number
  readonly resumeId: string | undefined
  /** A resumed session until its initialize answer arrives: prompts wait (it may turn out gone). */
  starting: boolean
  /** A user turn has been sent in this process. */
  private prompted = false
  /** The agent's session id: the resumed one, or the first `system init`'s. */
  sessionId: string | null = null
  /** The agent no longer has the session asked for with `--resume`. */
  gone = false
  /** The model this process was spawned with, checked against the agent's list at initialize. */
  private startModel: string | null
  private args: string[]
  private proc: ChildProcessWithoutNullStreams | null = null
  private pending = new Map<string, { card: Card, input: Record<string, unknown> }>()
  /** Tool steps awaiting their result: the call's id to the step item. */
  private running = new Map<string, Extract<Item, { k: 'step' }>>()
  private turns = 0
  /** Turns sent in this process: a card made between turns stands until the next one. */
  private turnNo = 0
  /** Cards made between turns, by item id, with the turnNo then. */
  private betweenCards = new Map<number, number>()
  /** Story 2.4: each live card's latest snapshot, with the counts of the poll it matches. */
  private liveSnaps = new Map<number, { counts: ChangeCounts, at: ChangeSnapshot }>()
  /** The file signature each live card was last snapshotted at (tried, kept or not). */
  private liveSnapSig = new Map<number, string>()
  /** The last counts seen for each live change card, by item id. */
  private liveCounts = new Map<number, ChangeCounts>()
  private currentText: number | null = null
  /** Story 3.3: files the user saved by hand that the agent has not heard about yet, in order. */
  private handEdits: string[] = []
  private handTimer: ReturnType<typeof setTimeout> | null = null
  private stopping = false
  private interrupting = false
  private interrupts = 0
  private controls = 0
  /** Control requests sent and not yet answered, by request id. */
  private inflight = new Map<string, { kind: 'mode' | 'model', value: string, quiet?: boolean }>()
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
    this.resumeId = opts.resumeId
    this.sessionId = opts.resumeId ?? null
    this.ownFrom = opts.resumeId ? 0 : this.items.length
    this.starting = !!opts.resumeId
    if (isMode(opts.mode)) this.mode = opts.mode
    this.startModel = opts.model || null
    this.model = this.startModel
    this.args = opts.args ?? claudeArgs({ mode: this.mode, model: this.startModel, resumeId: opts.resumeId })
  }

  /** This session's own items (what its transcript file holds). */
  ownItems(): Item[] { return this.items.slice(this.ownFrom).filter(i => i.k !== 'ended') }

  /** The first prompt's first line, about 60 characters: the session's label in the list. */
  label(): string {
    const u = this.items.slice(this.ownFrom).find(i => i.k === 'user') as Extract<Item, { k: 'user' }> | undefined
    const l = (u?.text.split('\n')[0] ?? '').trim()
    return l.length > 60 ? l.slice(0, 59) + '…' : l
  }

  get busy() { return this.turns > 0 }
  get cards(): Card[] { return [...this.pending.values()].map(p => p.card) }

  info(): SessionInfo {
    return { mode: this.mode, model: this.model, activeModel: this.activeModel, allowAll: this.allowAll, starting: this.starting, commands: this.commands, models: this.models }
  }

  snapshot() {
    return { items: this.items, cards: this.cards, busy: this.busy, ended: this.ended, info: this.info() }
  }

  private emitInfo() { this.emitWire({ t: 'info', info: this.info() }) }
  private note(text: string) { this.emitWire({ t: 'note', text }) }

  private control(kind: 'mode' | 'model', request: Record<string, unknown>, value: string, quiet = false): boolean {
    const id = `${kind}-${++this.controls}`
    if (!this.send({ type: 'control_request', request_id: id, request })) return false
    this.inflight.set(id, { kind, value, quiet })
    return true
  }

  /** E01-REQ-12: the mode changes once the CLI confirms it. */
  setMode(mode: unknown): boolean {
    if (!isMode(mode)) return false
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
   * A change card for `path`, once per file per turn (Q2a, story 2.4): placed where Omnod first
   * sees the file change in that turn; between turns, once per burst of edits until a turn runs.
   * Returns false when that card already exists.
   */
  noteChange(path: string, counts?: ChangeCounts): boolean {
    const had = this.items.findLast((i, n) => n >= this.ownFrom && i.k === 'change' && i.path === path)
    // One card per file per turn: this turn's live card takes the counts.
    if (had?.k === 'change' && had.live) {
      if (counts) this.liveCounts.set(had.id, counts)
      return false
    }
    // One outside edit burst, one card: a card made between turns stands until a turn runs.
    if (had && !this.busy && this.betweenCards.get(had.id) === this.turnNo) return false
    const c = counts ?? { add: 0, del: 0 }
    if (this.busy) {
      const id = newId()
      if (counts) this.liveCounts.set(id, counts)
      this.push({ k: 'change', id, path, live: true })
    } else {
      // Not during a turn (a hand edit between turns): frozen at once; its snapshot follows.
      const it: Extract<Item, { k: 'change' }> = { k: 'change', id: newId(), path, add: c.add, del: c.del, ...(c.binary ? { binary: true as const } : {}), ...(c.added ? { added: true as const } : {}) }
      this.push(it)
      this.betweenCards.set(it.id, this.turnNo)
      if (counts) void this.attachSnapshots([it])
    }
    return true
  }

  /**
   * Story 2.4: the git objects of frozen cards' moments, taken after the freeze (it never waits on
   * them) and sent as a second `freeze` update. The owner attaches ids only when the objects'
   * own counts equal the card's frozen counts (INV-7); otherwise the card keeps opening the
   * current diff.
   */
  private async attachSnapshots(cards: Extract<Item, { k: 'change' }>[]) {
    const want = cards.filter(it => !it.binary && typeof it.add === 'number' && typeof it.del === 'number')
    if (!this.snapshotFor || !want.length) return
    let snaps: (ChangeSnapshot | null)[] = []
    try { snaps = await this.snapshotFor(want.map(it => ({ path: it.path, counts: { add: it.add!, del: it.del!, ...(it.added ? { added: true } : {}) } }))) } catch { return }
    want.forEach((it, i) => {
      const at = snaps[i]
      if (!at || it.at || !this.items.includes(it)) return
      it.at = at
      this.emitWire({ t: 'freeze', id: it.id, add: it.add!, del: it.del!, ...(it.binary ? { binary: true as const } : {}), ...(it.added ? { added: true as const } : {}), at })
    })
  }

  /** The turn ended: its live change cards take their last counts and never change again. */
  /** Updates the last known counts of live cards from the Changes list (every list the watcher sends). */
  seeCounts(files: readonly ({ path: string } & ChangeCounts)[]) {
    for (const it of this.items) {
      if (it.k !== 'change' || !it.live) continue
      const f = files.find(x => x.path === it.path)
      if (f) this.liveCounts.set(it.id, { add: f.add, del: f.del, ...(f.binary ? { binary: true } : {}), ...(f.added ? { added: true } : {}) })
    }
  }

  /**
   * Story 2.4: a poll's files that have not changed since the poll before. A live card's file
   * that settled at a new signature is snapshotted against that poll's counts and kept as the
   * card's latest snapshot, so a file committed or accepted before the turn ends still freezes
   * with a moment. A file written continuously is not hashed every poll.
   */
  async seeStable(files: readonly ({ path: string, sig: string } & ChangeCounts)[]): Promise<void> {
    if (!this.snapshotFor) return
    const todo: { it: Extract<Item, { k: 'change' }>, sig: string, counts: ChangeCounts }[] = []
    for (const it of this.items) {
      if (it.k !== 'change' || !it.live) continue
      const f = files.find(x => x.path === it.path)
      if (!f || f.binary || this.liveSnapSig.get(it.id) === f.sig) continue
      this.liveSnapSig.set(it.id, f.sig)
      todo.push({ it, sig: f.sig, counts: { add: f.add, del: f.del, ...(f.added ? { added: true } : {}) } })
    }
    if (!todo.length) return
    let snaps: (ChangeSnapshot | null)[] = []
    try { snaps = await this.snapshotFor(todo.map(t => ({ path: t.it.path, counts: t.counts }))) } catch { return }
    todo.forEach((t, i) => {
      const at = snaps[i]
      // Still live and still at that signature: newer snapshots win.
      if (at && t.it.live && this.liveSnapSig.get(t.it.id) === t.sig) this.liveSnaps.set(t.it.id, { counts: t.counts, at })
    })
  }

  /** Set by the owner: polls the changes now, so a freeze sees the file as it is at the turn's end. */
  settle: (() => Promise<void>) | null = null
  /** Set by the owner: the Changes list's counts for a path now, null when it is not listed. */
  countsFor: ((path: string) => ChangeCounts | null) | null = null
  /**
   * Set by the owner (story 2.4): the git objects of each card's moment, in order; null for a card
   * whose objects would not show exactly its counts (or none can be taken: binary, outside git).
   */
  snapshotFor: ((cards: { path: string, counts: ChangeCounts }[]) => Promise<(ChangeSnapshot | null)[]>) | null = null

  /**
   * The turn ended: its live change cards are frozen, after one poll, with the Changes list's counts
   * then (the last known counts for a file no longer listed). Cards of a turn started meanwhile stay live.
   * The snapshots of the cards frozen with the list's counts follow (story 2.4).
   */
  private freezeSoon() {
    const ids = new Set(this.items.filter(i => i.k === 'change' && i.live).map(i => i.id))
    if (!ids.size) return
    if (!this.settle) { this.freezeChanges(ids); return }
    void this.settle().catch(() => {}).then(() => { void this.attachSnapshots(this.freezeChanges(ids)) })
  }

  /**
   * Freezes the live cards in `ids`; returns those frozen with the Changes list's counts (their
   * snapshots follow). A file that left the list (committed, accepted, reverted) freezes with its
   * latest live snapshot's counts and ids, so the card and its then-diff agree (INV-7).
   */
  private freezeChanges(ids: Set<number>): Extract<Item, { k: 'change' }>[] {
    const listed: Extract<Item, { k: 'change' }>[] = []
    for (const it of this.items) {
      if (it.k !== 'change' || !it.live || !ids.has(it.id)) continue
      const counted = this.countsFor?.(it.path)
      const snap = counted ? undefined : this.liveSnaps.get(it.id)
      const at = snap?.at
      const c = counted ?? snap?.counts ?? this.liveCounts.get(it.id) ?? { add: 0, del: 0 }
      if (counted) listed.push(it)
      this.liveCounts.delete(it.id)
      this.liveSnaps.delete(it.id)
      this.liveSnapSig.delete(it.id)
      delete it.live
      it.add = c.add
      it.del = c.del
      if (c.binary) it.binary = true
      if (c.added) it.added = true
      if (at) it.at = at
      this.emitWire({ t: 'freeze', id: it.id, add: c.add, del: c.del, ...(c.binary ? { binary: true as const } : {}), ...(c.added ? { added: true as const } : {}), ...(at ? { at } : {}) })
    }
    return listed
  }

  /**
   * Story 3.3: the user saved `path` by hand. While the agent works, the note goes into its running
   * turn once the saves have been quiet for HAND_EDIT_QUIET_MS; while it is idle, the note waits for
   * the user's next message. Never starts a turn by itself.
   */
  noteHandEdit(path: string) {
    if (!this.handEdits.includes(path)) this.handEdits.push(path)
    if (this.handTimer) { clearTimeout(this.handTimer); this.handTimer = null }
    if (this.busy) this.armHandNote()
  }

  /** The paths waiting to be told (tests). */
  get pendingHandEdits(): readonly string[] { return this.handEdits }

  private armHandNote() {
    this.handTimer = setTimeout(() => {
      this.handTimer = null
      this.sendHandNote()
    }, HAND_EDIT_QUIET_MS)
    this.handTimer.unref?.()
  }

  /**
   * Sends the note into the running turn. Checked against Claude Code 2.1.346: a `user` message
   * sent mid-turn joins that turn (the agent reads it at its next step) and the turn still ends
   * with one `result`, so it is not counted as a turn. Idle by then: it waits for the next prompt.
   */
  private sendHandNote() {
    if (!this.handEdits.length || !this.busy || !this.alive || this.starting) return
    const paths = this.handEdits
    if (!this.send({ type: 'user', message: { role: 'user', content: handEditNote(paths, true) } })) return
    this.handEdits = []
    this.push({ k: 'step', id: newId(), text: `told Claude: edited by hand ${paths.join(', ')}` })
  }

  /**
   * Sends a turn. Slash commands go unchanged as the text. Attachments follow the text as one
   * `<file path="…">` text block each; the stream shows only their names.
   */
  prompt(text: string, attachments: Attachment[] = []): boolean {
    const t = text.trim()
    if (!t || !this.alive || this.starting) return false
    this.prompted = true
    this.currentText = null
    this.lastError = ''
    this.lastStderr = ''
    // Story 3.3: hand edits the agent has not heard about go first, as their own text block.
    const hand = this.handEdits.length ? this.handEdits : null
    const files = attachments.map(a => ({ type: 'text', text: `<file path="${a.path.replace(/"/g, '&quot;')}">\n${a.text}\n</file>` }))
    const content = attachments.length || hand
      ? [...(hand ? [{ type: 'text', text: handEditNote(hand, false) }] : []), { type: 'text', text: t }, ...files]
      : t
    // Sent first: a message that could not go is refused whole (the phone puts it back in the
    // box), so it must not also stay in the chat as if Claude had been asked.
    if (!this.send({ type: 'user', message: { role: 'user', content } })) return false
    const item: Item = { k: 'user', id: newId(), text: t }
    if (attachments.length) item.files = attachments.map(a => a.path)
    this.push(item)
    if (hand) {
      // Said in chat only once the note has gone.
      this.push({ k: 'step', id: newId(), text: `told Claude: edited by hand ${hand.join(', ')}` })
      this.handEdits = []
      if (this.handTimer) { clearTimeout(this.handTimer); this.handTimer = null }
    }
    this.turns++
    this.turnNo++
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
      case 'tool': {
        this.currentText = null
        const it: Extract<Item, { k: 'step' }> = { k: 'step', id: newId(), text: ev.step, tool: { name: ev.name, input: ev.input, running: true } }
        if (ev.id) this.running.set(ev.id, it)
        else delete it.tool!.running
        this.push(it)
        break
      }
      case 'tool_result': {
        const it = this.running.get(ev.id)
        if (!it?.tool) break
        this.running.delete(ev.id)
        delete it.tool.running
        it.tool.output = ev.text
        if (ev.isError) it.tool.error = true
        if (ev.cut) it.tool.cut = true
        this.emitWire({ t: 'step_out', id: it.id, output: ev.text, ...(ev.isError ? { error: true as const } : {}), ...(ev.cut ? { cut: true as const } : {}) })
        break
      }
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
      case 'result': {
        let outcome = ev.outcome
        if (outcome === 'gone') {
          if (this.resumeId && !this.prompted) {
            // E01-REQ-18: the agent no longer has this session; it exits next. Not an error card.
            this.gone = true
            break
          }
          outcome = ev.fallback ?? 'error'
        }
        this.currentText = null
        this.stopRunning()
        // A real turn end is a result after a prompt, not an exit or a stray result.
        const turnEnded = this.turns > 0
        if (this.turns > 0) this.turns--
        if (outcome === 'stopped' && this.interrupting) {
          // Nothing waits once the stopped turn is over: drop any card it left.
          if (this.turns === 0) for (const id of [...this.pending.keys()]) { this.pending.delete(id); this.emitWire({ t: 'card_done', id }) }
          this.push({ k: 'stopped', id: newId() })
        }
        else if (outcome !== 'ok') {
          this.lastError = (ev.message || 'The turn ended with an error.').slice(0, 500)
          this.push({ k: 'note', id: newId(), text: this.lastError, tone: 'error' })
        }
        this.interrupting = false
        // The agent ended first: an unsent hand-edit note waits for the next message.
        if (!this.busy && this.handTimer) { clearTimeout(this.handTimer); this.handTimer = null }
        if (!this.busy) this.freezeSoon()
        this.emitWire({ t: 'busy', busy: this.busy })
        if (turnEnded) this.emit('turn_end')
        break
      }
      case 'init':
        if (ev.sessionId && ev.sessionId !== this.sessionId) {
          const prev = this.sessionId ? { id: this.sessionId, from: this.ownFrom } : null
          if (prev) {
            // A new id mid-run (/clear): the new session starts at the prompt in flight.
            let i = this.items.length
            if (this.busy) for (let k = this.items.length - 1; k >= this.ownFrom; k--) if (this.items[k]!.k === 'user') { i = k; break }
            this.ownFrom = i
          }
          this.sessionId = ev.sessionId
          this.emit('session', ev.sessionId, prev && { ...prev, to: this.ownFrom })
        }
        if (ev.model && ev.model !== this.activeModel) { this.activeModel = ev.model; this.emitInfo() }
        if (ev.mode && ev.mode !== this.mode) { this.mode = ev.mode; this.emitInfo() }
        break
      case 'mode':
        if (ev.mode !== this.mode) { this.mode = ev.mode; this.emitInfo() }
        break
      case 'init_info':
        this.starting = false
        this.commands = ev.commands
        this.models = ev.models
        if (ev.mode) this.mode = ev.mode
        this.emit('models', ev.models.map(m => m.value))
        if (this.startModel && ev.models.length && !ev.models.some(m => m.value === this.startModel)) {
          // A saved model the agent no longer offers: back to its default, and forget it.
          this.model = null
          this.emit('drop_model', this.startModel)
          const def = ev.models.find(m => m.value === 'default')
          if (def) this.control('model', { subtype: 'set_model', model: def.value }, def.value, true)
        }
        this.startModel = null
        this.emitInfo()
        break
      case 'control_result': {
        // A refused initialize still means the agent is up: prompts may go.
        if (ev.requestId === 'init' && this.starting) { this.starting = false; this.emitInfo() }
        const c = this.inflight.get(ev.requestId)
        if (!c) break
        this.inflight.delete(ev.requestId)
        if (!ev.ok) {
          if (c.quiet) break
          const what = c.kind === 'mode' ? 'mode' : 'model'
          this.note(`Claude kept its ${what}: ${ev.error || 'the change was refused.'}`)
          break
        }
        if (c.kind === 'mode') this.mode = ev.value || c.value
        else if (c.quiet) { if (ev.value) this.activeModel = ev.value }
        else { this.model = c.value; if (ev.value) this.activeModel = ev.value }
        // The user's pick, confirmed by the CLI: remembered for the next session (never allow all).
        if (!c.quiet) this.emit('remember', c.kind, c.kind === 'mode' ? this.mode : c.value)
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

  /** Steps still awaiting a result when their turn ends never get one: they stop saying Running…. */
  private stopRunning() {
    for (const it of this.running.values()) {
      if (!it.tool?.running) continue
      delete it.tool.running
      this.emitWire({ t: 'step_out', id: it.id })
    }
    this.running.clear()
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
    this.stopRunning()
    this.inflight.clear()
    if (this.handTimer) { clearTimeout(this.handTimer); this.handTimer = null }
    this.freezeSoon()
    if (!this.stopping && !this.gone) {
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
