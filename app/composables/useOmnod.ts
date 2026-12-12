// The WebSocket client: reconnects by itself and holds the reactive state the Chat surface renders.
import { reactive, readonly, shallowReactive } from 'vue'

/** 'checking' is the page's own state until the server's first hello. */
export type AgentState = 'ready' | 'signed-out' | 'not-found' | 'unknown' | 'checking'
export interface QuestionOption { label: string, description?: string }
export interface Question { question: string, header?: string, options: QuestionOption[], multiSelect?: boolean }
/** A tool step's whole call: input text, then the output once it came (`running` until then). */
export interface StepTool { name: string, input: string, output?: string, error?: boolean, cut?: boolean, running?: boolean }
export type Item =
  | { k: 'user', id: number, text: string, files?: string[] }
  | { k: 'agent', id: number, text: string }
  | { k: 'step', id: number, text: string, tool?: StepTool }
  | { k: 'note', id: number, text: string, tone?: 'error' }
  | { k: 'stopped', id: number }
  | { k: 'error', id: number, title: string, detail: string }
  | { k: 'ended', id: number }
  /**
   * `live`: its turn runs, the counts come from the Changes list; then `add`/`del` are frozen in.
   * `at`: the git objects of that moment (story 2.4); tapping the card shows them as the then-diff.
   */
  | { k: 'change', id: number, path: string, add?: number, del?: number, binary?: boolean, added?: boolean, live?: boolean, at?: ChangeMoment }
/** A change card's moment: git object ids of the staged and the working text it counted. */
export interface ChangeMoment { staged?: string, working?: string }
/** Two moments are the same card's (null: the live diff). */
export const sameMoment = (a: ChangeMoment | null | undefined, b: ChangeMoment | null | undefined) =>
  !!a === !!b && (a?.staged ?? '') === (b?.staged ?? '') && (a?.working ?? '') === (b?.working ?? '')
export type Card =
  | { id: string, kind: 'permission', tool: string, summary: string, plan?: string }
  | { id: string, kind: 'question', questions: Question[] }

export interface AgentCommand { name: string, description: string, argumentHint: string }
export interface AgentModel { value: string, displayName: string, description: string }
export interface SessionInfo {
  mode: string
  model: string | null
  activeModel: string | null
  allowAll: boolean
  /** a resumed session the agent has not answered yet */
  starting?: boolean
  commands: AgentCommand[]
  models: AgentModel[]
}

/** A session Omnod started in this project (E01-REQ-17). Times are ms since the epoch. */
export interface SessionEntry { id: string, started: number, lastActive: number, label: string, gone?: boolean }

/** A file whose working copy differs from git's staged copy (E02-REQ-01). */
export interface ChangedFile {
  path: string
  /** `added`: new and untracked */
  status: 'modified' | 'added' | 'deleted'
  add: number
  del: number
  /** binary or too large: no counts, no diff */
  binary?: boolean
  /** it changed at the last poll */
  changing?: boolean
  /** the user's own hand edit that could not be staged on its own (story 3.3) */
  yours?: boolean
}
/** `repo: false`: the project is not a git repository. `tooMany`: too many changes to list. */
export interface Changes { repo: boolean, files: ChangedFile[], tooMany?: boolean }
/** One entry of a project folder (E03-REQ-01). `link-out`: a link out of the project, never opened. */
export interface TreeEntry { name: string, kind: 'dir' | 'file' | 'link-out' }
/** A folder's listing, or why it has none ("Can't read this folder"). */
export type Listing = { entries: TreeEntry[] } | { error: string }
/** The open file of the file view (E03-REQ-02): its text, or why there is none. */
export interface OpenFile {
  path: string
  text: string | null
  binary?: boolean
  deleted?: boolean
  note?: string
  /** story 3.3: the hash of the bytes read (a save's base) and the line ending; absent: read-only */
  hash?: string
  eol?: 'lf' | 'crlf'
  /** shown but not editable, and why ("Mixed line endings: read-only here") */
  readonly?: string
}
/** The base of a file that is gone (Keep mine over a deletion): the server writes it back. */
export const NO_FILE = 'none'
/**
 * A hand edit in progress (story 3.3), per file, kept while Omnod is open. `base`: the hash of the
 * disk text it started from, which Save is checked against (INV-4); `original`: that text, as the
 * editor has it, so an unchanged draft is not "unsaved". `editing`: the editor takes typing.
 * `diskChanged`: the file on disk moved on from `base` (not poured into the editor). `conflict`: a
 * refused save, the disk's version to show beside the user's (null text: binary, too large or gone).
 */
export interface Draft {
  path: string
  base: string
  eol: 'lf' | 'crlf'
  original: string
  text: string
  editing: boolean
  saving: boolean
  diskChanged: boolean
  /** the base is a disk version shown as a conflict that can't be edited (binary, too large, mixed): Save keeps mine over it */
  keep?: boolean
  conflict: { text: string | null, hash: string, deleted?: boolean } | null
}
/** A draft with edits not saved yet. */
export const isDirty = (d: Draft | undefined | null) => !!d && d.text !== d.original
export interface SaveReply { ok: boolean, message?: string, hash?: string, conflict?: { text: string | null, hash: string }, deleted?: boolean, yours?: boolean }
/** One matching line of a text search (E03-REQ-05): 1-based `line`, the line cut around the match. */
export interface SearchHit { path: string, line: number, text: string }
/**
 * Find (story 3.2), kept while the sheets are closed, cleared with the project. `nameQuery`: the
 * Files sheet's name box. `query`: the Search sheet's box. `files`: the project's file list for
 * name find, fetched once per open project (again when a little old). `text`: the last
 * text search's results, for `text.q` with its toggles; `capped` when more lines matched, `stopped`
 * when it ran out of time, `invalid` when Pattern was on and the expression was refused.
 * `searching`: the text the search on its way is for. `regex` (`.*` Pattern) and `matchCase` (`Aa`):
 * the text search's toggles, kept on the phone. `nameRegex` and `nameMatchCase`: the name box's own
 * pair, kept apart. `folded`: the result files whose lines are folded away.
 */
export interface Find {
  nameQuery: string
  query: string
  files: { project: string, list: string[], truncated: boolean } | null
  filesState: 'idle' | 'loading' | 'ready' | 'failed'
  text: { q: string, regex: boolean, matchCase: boolean, hits: SearchHit[], capped: boolean, stopped: boolean, invalid?: boolean, failed?: boolean } | null
  searching: string | null
  regex: boolean
  matchCase: boolean
  nameRegex: boolean
  nameMatchCase: boolean
  folded: Record<string, true>
}

/** Where the Search sheet's toggles are kept on the phone; the name box's under their own key. */
export const FIND_OPTIONS_KEY = 'omnod.find'
export const NAME_OPTIONS_KEY = 'omnod.findNames'
function savedOptions(key: string): { regex: boolean, matchCase: boolean } {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null')
    return { regex: v?.regex === true, matchCase: v?.matchCase === true }
  } catch {
    return { regex: false, matchCase: false }
  }
}
function saveOptions(key: string, o: { regex: boolean, matchCase: boolean }) {
  try { globalThis.localStorage?.setItem(key, JSON.stringify(o)) } catch { /* private mode: not kept */ }
}
function savedFindOptions() {
  const n = savedOptions(NAME_OPTIONS_KEY)
  return { ...savedOptions(FIND_OPTIONS_KEY), nameRegex: n.regex, nameMatchCase: n.matchCase }
}

/** One file's staged and working copies, for the diff view. */
export interface Diff {
  path: string
  status: ChangedFile['status'] | 'clean'
  staged: string | null
  working: string | null
  binary?: boolean
  /** no diff to show, and why ("Not a git repository") */
  note?: string
  /** INV-4: echoed with every nod, so the server can refuse when the file moved on */
  stagedHash?: string
  workingHash?: string
  /** a change card's moment (story 2.4): read-only history, no nods */
  then?: boolean
  /** with `then`: that moment is the same as now, so the live diff (with its nod bar) takes its place */
  current?: boolean
}

/** One change as the diff view has it (a `@codemirror/merge` chunk's ranges). */
export interface ChunkRange { fromA: number, toA: number, fromB: number, toB: number }
export interface Nod { scope: 'file' | 'change', verdict: 'accept' | 'reject', index?: number, chunk?: ChunkRange }
export interface NodReply { ok: boolean, message?: string, stale?: boolean, undo?: { token: string, what: string } }

interface State {
  connected: boolean
  /** bumped by every hello, so cards remount fresh after a reconnect */
  helloCount: number
  everConnected: boolean
  agent: AgentState
  project: { name: string, path: string } | null
  /** shallow: each item is its own reactive object, so a delta re-renders only its message */
  items: Item[]
  cards: Card[]
  busy: boolean
  ended: boolean
  /** mode, model, allow all, commands and models of the current session */
  info: SessionInfo | null
  notice: string
  /** a refused prompt to put back in the box; `n` changes each time */
  restore: { n: number, text: string, files: string[] } | null
  announce: string
  themeTick: number
  /** the current project's sessions, newest first */
  sessions: SessionEntry[]
  /** the showing session's id, null until a fresh one reports it */
  sessionId: string | null
  /** the open project's changed files; null until the server's first look */
  changes: Changes | null
  /** the open diff's file, and its copies once they arrive */
  diffPath: string | null
  /** the open diff's moment when it is a change card's then-diff, null for the live diff */
  diffAt: ChangeMoment | null
  diff: Diff | null
  /** bumped when the server refused a nod as stale: the diff view rebuilds from the new copies */
  diffRebuild: number
  /** a reject's Undo, shown for about 8 s (Q1a) */
  undo: { token: string, what: string, n: number } | null
  /** a short line about the last nod or undo ("The file changed. Here is the new diff.") */
  nodNote: { text: string, n: number } | null
  /** why the project picker's New project was refused, shown under its name field; `n` changes each time */
  createError: { text: string, n: number } | null
  /** the Files sheet's folders as last listed, by path ('' is the project) */
  tree: Record<string, Listing>
  /** the folders open in the Files sheet; they stay open while the sheet is closed */
  expanded: Record<string, true>
  /** the file view's tabs, in the order opened (E03-REQ-03) */
  openFiles: string[]
  /** the file showing in the file view, and its text once it arrives */
  filePath: string | null
  file: OpenFile | null
  /** story 3.3: hand edits by path; they stay while Omnod is open (a reload asks first) */
  drafts: Record<string, Draft>
  find: Find
}

const state = reactive<State>({
  connected: false,
  helloCount: 0,
  everConnected: false,
  agent: 'checking',
  project: null,
  items: shallowReactive([]) as Item[],
  cards: [],
  busy: false,
  ended: false,
  info: null,
  notice: '',
  restore: null,
  announce: '',
  themeTick: 0,
  sessions: [],
  sessionId: null,
  changes: null,
  diffPath: null,
  diffAt: null,
  diff: null,
  diffRebuild: 0,
  undo: null,
  nodNote: null,
  createError: null,
  tree: {},
  expanded: {},
  openFiles: [],
  filePath: null,
  file: null,
  drafts: {},
  find: { nameQuery: '', query: '', files: null, filesState: 'idle', text: null, searching: null, ...savedFindOptions(), folded: {} },
})

/** How long the Undo notice stays (Q1a: about 8 s; the server keeps the copy a little longer). */
export const UNDO_SHOW_MS = 8000
let undoTimer: ReturnType<typeof setTimeout> | null = null
let noteTimer: ReturnType<typeof setTimeout> | null = null
let rid = 0
/** The text search whose reply is wanted; older replies are dropped. */
let searchRid = 0
let filesAt = 0
const FILES_FRESH_MS = 30_000

function clearFind() {
  searchRid++
  // The toggles are the phone's, not the project's: they stay.
  state.find = { nameQuery: '', query: '', files: null, filesState: 'idle', text: null, searching: null, regex: state.find.regex, matchCase: state.find.matchCase, nameRegex: state.find.nameRegex, nameMatchCase: state.find.nameMatchCase, folded: {} }
}

/** The project's files for name find (the same list as `@`), once per open project. */
async function loadFindFiles(force = false) {
  const project = state.project?.path
  if (!project) return
  const f = state.find
  if (f.filesState === 'loading') return
  // A list a little old is fetched again: the agent adds and removes files.
  if (!force && f.filesState === 'ready' && f.files?.project === project && Date.now() - filesAt < FILES_FRESH_MS) return
  f.filesState = 'loading'
  try {
    const r = await fetch('/api/files')
    if (!r.ok) throw new Error(String(r.status))
    const j = await r.json()
    // The project switched meanwhile: this list is not the open one's.
    if (state.find !== f || j.root !== project || state.project?.path !== project) { if (state.find === f) f.filesState = 'idle'; return }
    f.files = { project, list: Array.isArray(j.files) ? j.files : [], truncated: !!j.truncated }
    f.filesState = 'ready'
    filesAt = Date.now()
  } catch {
    if (state.find === f) f.filesState = 'failed'
  }
}
const replies = new Map<number, (r: any) => void>()

function showUndo(u: { token: string, what: string } | null) {
  if (undoTimer) { clearTimeout(undoTimer); undoTimer = null }
  state.undo = u ? { ...u, n: (state.undo?.n ?? 0) + 1 } : null
  if (u) {
    say(`Rejected ${u.what}. Undo is offered for a few seconds.`)
    undoTimer = setTimeout(() => { undoTimer = null; state.undo = null }, UNDO_SHOW_MS)
  }
}

function showNodNote(text: string) {
  if (noteTimer) clearTimeout(noteTimer)
  state.nodNote = { text, n: (state.nodNote?.n ?? 0) + 1 }
  say(text)
  noteTimer = setTimeout(() => { noteTimer = null; state.nodNote = null }, 5000)
}

/** A nod or undo with no reply by then settles as failed, so the nod bar never stays busy. */
const REPLY_MS = 20_000

/** Sends a nod or an undo and resolves its reply; a lost connection or no reply resolves as refused. */
function request<R extends { ok: boolean, message?: string } = NodReply>(msg: Record<string, unknown>, lost = 'No answer from Omnod. Check the diff.'): Promise<R> {
  const id = ++rid
  return new Promise((done) => {
    if (!send({ ...msg, rid: id })) { done({ ok: false, message: 'Not connected.' } as R); return }
    const timer = setTimeout(() => {
      if (!replies.delete(id)) return
      showNodNote(lost)
      done({ ok: false, message: 'No answer from Omnod.' } as R)
    }, REPLY_MS)
    replies.set(id, (r: R) => { clearTimeout(timer); done(r) })
  })
}

let ws: WebSocket | null = null
let retry = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null
let started = false
const byId = new Map<number, Item>()
/** The last prompt sent, kept until the server takes or refuses it. */
let lastPrompt: { text: string, files: string[] } | null = null

function say(text: string) {
  // Re-set so the same words are announced again.
  state.announce = ''
  setTimeout(() => { state.announce = text }, 50)
}

function setItems(list: Item[]) {
  byId.clear()
  const items = list.map((i) => {
    const r = reactive(i) as Item
    byId.set(i.id, r)
    return r
  })
  state.items.splice(0, state.items.length, ...items)
}

function cardWords(c: Card) {
  if (c.kind === 'permission' && c.plan !== undefined) return 'Claude has a plan and wants to start'
  return c.kind === 'permission' ? `Claude wants to use ${c.tool}${c.summary ? ': ' + c.summary : ''}` : 'Claude has a question'
}

function onMessage(raw: string) {
  let m: any
  try { m = JSON.parse(raw) } catch { return }
  switch (m.t) {
    case 'hello':
      state.helloCount++
      state.agent = m.agent
      // Another project: its tree and open files are not the old one's.
      if ((m.project?.path ?? null) !== (state.project?.path ?? null)) {
        state.tree = {}
        state.expanded = {}
        state.openFiles = []
        // Hand edits belong to their project: unsaved ones are kept under it and come back, with
        // their tabs, when it is opened again (never dropped silently).
        stashDrafts(state.project?.path ?? null)
        state.drafts = takeStash(m.project?.path ?? null)
        state.openFiles.push(...Object.keys(state.drafts))
        clearFind()
        // The server dropped the old project's open file with it.
        state.filePath = null
        state.file = null
        // A then-diff is a card of the old project's: it closes rather than be asked for here.
        if (state.diffAt) {
          state.diffPath = null
          state.diffAt = null
          state.diff = null
        }
      }
      state.project = m.project
      // A project opened: an old New project refusal must not come back with the picker.
      if (m.project) state.createError = null
      setItems(m.items || [])
      state.cards = m.cards || []
      state.busy = !!m.busy
      state.ended = !!m.ended
      state.info = m.info ?? null
      state.sessions = Array.isArray(m.sessions) ? m.sessions : []
      state.sessionId = m.sessionId ?? null
      if (m.changes !== undefined) state.changes = m.changes ?? null
      // A reconnect or another project: ask again for the open diff.
      if (state.diffPath) send({ t: 'diff', path: state.diffPath, ...(state.diffAt ? { at: state.diffAt } : {}) })
      if (state.filePath) send({ t: 'read', path: state.filePath })
      if (state.cards[0]) say('waiting for you. ' + cardWords(state.cards[0]))
      break
    case 'agent':
      state.agent = m.state
      break
    case 'item': {
      const r = reactive(m.item) as Item
      byId.set(m.item.id, r)
      state.items.push(r)
      if (m.item.k === 'error') say(`Session ended. ${m.item.detail}`)
      break
    }
    case 'delta': {
      const it = byId.get(m.id)
      if (it && 'text' in it) it.text += m.text
      break
    }
    case 'patch': {
      const it = byId.get(m.id)
      if (it && 'text' in it) it.text = m.text
      break
    }
    case 'step_out': {
      // A tool step's result arrived, or its turn ended without one (no output: it stops running).
      const it = byId.get(m.id)
      if (it && it.k === 'step' && it.tool) {
        delete it.tool.running
        if (typeof m.output === 'string') {
          it.tool.output = m.output
          if (m.error) it.tool.error = true
          if (m.cut) it.tool.cut = true
        }
      }
      break
    }
    case 'card':
      if (!state.cards.some(c => c.id === m.card.id)) state.cards.push(m.card)
      say('waiting for you. ' + cardWords(m.card))
      break
    case 'card_done':
      state.cards = state.cards.filter(c => c.id !== m.id)
      break
    case 'busy':
      state.busy = !!m.busy
      break
    case 'ended':
      state.ended = !!m.ended
      break
    case 'info':
      state.info = m.info
      break
    case 'sessions':
      state.sessions = Array.isArray(m.sessions) ? m.sessions : []
      state.sessionId = m.sessionId ?? null
      break
    case 'note':
      state.notice = m.text
      say(m.text)
      break
    case 'notice':
      // E02-REQ-12: "Set up git in <name> (no remote)", in the same quiet line as the nods' notes.
      if (typeof m.text === 'string' && m.text) showNodNote(m.text)
      break
    case 'error':
      if (m.refused === 'create') {
        state.createError = { text: m.message, n: (state.createError?.n ?? 0) + 1 }
        say(m.message)
        break
      }
      if (m.refused === 'prompt' && lastPrompt) {
        state.restore = { n: (state.restore?.n ?? 0) + 1, ...lastPrompt }
        lastPrompt = null
      }
      state.notice = m.message
      say(m.message)
      break
    case 'theme':
      state.themeTick++
      break
    case 'changes':
      state.changes = { repo: !!m.repo, files: Array.isArray(m.files) ? m.files : [], ...(m.tooMany ? { tooMany: true } : {}) }
      break
    case 'ls':
      // A listing of another project (it switched meanwhile) is dropped.
      if (typeof m.dir === 'string' && m.project === (state.project?.path ?? '')) {
        state.tree[m.dir] = Array.isArray(m.entries) ? { entries: m.entries } : { error: typeof m.error === 'string' ? m.error : "Can't read this folder" }
      }
      break
    case 'read':
      if (m.path === state.filePath) {
        state.file = {
          path: m.path, text: typeof m.text === 'string' ? m.text : null,
          ...(m.binary ? { binary: true } : {}), ...(m.deleted ? { deleted: true } : {}), ...(typeof m.note === 'string' ? { note: m.note } : {}),
          ...(typeof m.hash === 'string' ? { hash: m.hash } : {}), ...(m.eol === 'crlf' || m.eol === 'lf' ? { eol: m.eol } : {}),
          ...(typeof m.readonly === 'string' ? { readonly: m.readonly } : {}),
        }
        // Story 3.3: a change on disk is never poured into a draft; the draft is told instead.
        const d = state.drafts[m.path]
        if (d) d.diskChanged = (typeof m.hash === 'string' ? m.hash : m.deleted ? NO_FILE : '') !== d.base
      }
      break
    case 'diff':
      // A then-diff and a live diff of the same file never stand in for each other.
      // A then-diff only for the moment asked for (two cards may share a path).
      if (m.path === state.diffPath && (m.then ? !!state.diffAt && sameMoment(m.at, state.diffAt) : !state.diffAt)) {
        state.diff = {
          path: m.path, status: m.status, staged: m.staged ?? null, working: m.working ?? null, binary: !!m.binary,
          ...(typeof m.note === 'string' ? { note: m.note } : {}),
          ...(!m.then && typeof m.stagedHash === 'string' && typeof m.workingHash === 'string' ? { stagedHash: m.stagedHash, workingHash: m.workingHash } : {}),
          ...(m.then ? { then: true } : {}),
          ...(m.then && m.current === true ? { current: true } : {}),
        }
      }
      break
    case 'search':
      // Only the latest search's reply; an older, slower one never overwrites it.
      if (m.rid !== searchRid || state.find.searching === null) break
      state.find.searching = null
      state.find.folded = {}
      state.find.text = {
        q: typeof m.q === 'string' ? m.q : '', regex: m.regex === true, matchCase: m.matchCase === true,
        hits: Array.isArray(m.hits) ? m.hits.filter((h: any) => h && typeof h.path === 'string' && Number.isInteger(h.line) && typeof h.text === 'string') : [],
        capped: !!m.capped, stopped: !!m.stopped, ...(m.invalid ? { invalid: true } : {}), ...(m.failed ? { failed: true } : {}),
      }
      say(state.find.text.invalid ? 'Not a valid pattern' : state.find.text.failed ? 'Search failed' : state.find.text.hits.length ? `${state.find.text.hits.length} matching lines` : 'No lines match')
      break
    case 'freeze': {
      // The change card's turn ended: its counts are fixed from now on.
      const it = byId.get(m.id)
      if (it && it.k === 'change') {
        it.add = m.add
        it.del = m.del
        if (m.binary) it.binary = true
        if (m.added) it.added = true
        if (m.at && typeof m.at === 'object') it.at = { ...m.at }
        delete it.live
      }
      break
    }
    case 'save': {
      const done = replies.get(m.rid)
      replies.delete(m.rid)
      done?.({
        ok: !!m.ok, ...(typeof m.message === 'string' ? { message: m.message } : {}), ...(typeof m.hash === 'string' ? { hash: m.hash } : {}),
        ...(m.conflict && typeof m.conflict === 'object' && typeof m.conflict.hash === 'string' ? { conflict: { text: typeof m.conflict.text === 'string' ? m.conflict.text : null, hash: m.conflict.hash } } : {}),
        ...(m.deleted ? { deleted: true } : {}), ...(m.yours ? { yours: true } : {}),
      } satisfies SaveReply)
      break
    }
    case 'nod':
    case 'undo': {
      const done = replies.get(m.rid)
      replies.delete(m.rid)
      const r: NodReply = { ok: !!m.ok, ...(typeof m.message === 'string' ? { message: m.message } : {}), ...(m.stale ? { stale: true } : {}), ...(m.undo ? { undo: m.undo } : {}) }
      if (m.t === 'nod' && r.stale) state.diffRebuild++
      if (r.undo) showUndo(r.undo)
      else if (m.t === 'undo') showUndo(null)
      if (r.message) showNodNote(r.message)
      done?.(r)
      break
    }
  }
}

/** The editor's text: one `\n` per line break, as CodeMirror keeps it. */
const editorText = (s: string | null) => (s ?? '').replace(/\r\n?/g, '\n')

/** Sends the draft's text, checked against `base`; the reply settles the draft (saved, or a conflict). */
async function saveDraft(path: string, base: string, keep: boolean): Promise<SaveReply> {
  const d = state.drafts[path]
  if (!d || d.saving) return { ok: false }
  d.saving = true
  const text = d.text
  const r = await request<SaveReply>({ t: 'save', path, base, text, eol: d.eol, ...(keep ? { keep: true } : {}) }, 'No answer from Omnod. Your edits are kept.')
  const now = state.drafts[path]
  if (now !== d) return r
  d.saving = false
  if (r.ok && r.hash) {
    // Saved: edit mode ends by itself (read-only again, ✎ back, keyboard closed). The view shows the
    // saved text until the file's own resend, which normally came before this reply.
    const f = state.file
    if (f && f.path === path && f.hash !== r.hash) state.file = { ...f, text, hash: r.hash, deleted: undefined, note: undefined, binary: undefined, readonly: undefined }
    if (d.text !== text) {
      // Typed on while the save was on its way: those edits are not the saved text. They stay as
      // a draft over what was saved (never dropped silently), and editing goes on.
      d.base = r.hash
      d.original = text
      d.keep = false
      d.diskChanged = false
      d.conflict = null
    } else {
      delete state.drafts[path]
    }
    say(r.yours ? `Saved ${path}. It stays in Changes as yours.` : `Saved ${path}`)
    if (r.yours) showNodNote(`Saved. ${path.split('/').pop()} stays in Changes, marked yours.`)
  } else if (r.conflict) {
    // E03-REQ-08: refused; both versions stay until the user picks.
    d.conflict = { text: r.conflict.text, hash: r.conflict.hash, ...(r.deleted ? { deleted: true } : {}) }
    say('The file changed since you started. Both versions are shown.')
  } else if (r.message) {
    showNodNote(r.message)
  }
  return r
}

/** Unsaved drafts of projects not showing, by project path: they come back when it is reopened. */
const stash = new Map<string, Record<string, Draft>>()
function stashDrafts(project: string | null) {
  if (!project) return
  const keep = Object.fromEntries(Object.entries(state.drafts).filter(([, d]) => isDirty(d)).map(([p, d]) => [p, { ...d, editing: false, saving: false }]))
  if (Object.keys(keep).length) stash.set(project, keep)
  else stash.delete(project)
}
function takeStash(project: string | null): Record<string, Draft> {
  if (!project) return {}
  const d = stash.get(project) ?? {}
  stash.delete(project)
  return d
}
/** Unsaved drafts of the showing project. */
const dirtyCount = () => Object.values(state.drafts).filter(isDirty).length

/** Story 3.3: leaving the page with unsaved edits asks first. */
function guardUnload(e: BeforeUnloadEvent) {
  if (!dirtyCount() && !stash.size) return
  e.preventDefault()
  e.returnValue = ''
}

function connect() {
  if (ws) return
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/_ws`
  const sock = new WebSocket(url)
  ws = sock
  sock.onopen = () => {
    retry = 0
    state.connected = true
    state.everConnected = true
    state.notice = ''
    state.themeTick++
  }
  sock.onmessage = ev => onMessage(typeof ev.data === 'string' ? ev.data : '')
  sock.onclose = () => {
    if (ws !== sock) return
    ws = null
    // Replies to a closed socket never come: the nods count as refused.
    for (const done of replies.values()) done({ ok: false, message: 'Not connected.' })
    replies.clear()
    // A search's reply never comes either.
    if (state.find.searching !== null) { searchRid++; state.find.searching = null }
    if (state.connected) say('reconnecting')
    state.connected = false
    schedule()
  }
  sock.onerror = () => { try { sock.close() } catch { /* already closed */ } }
}

function schedule() {
  if (retryTimer) return
  const delay = Math.min(5000, 500 * 2 ** retry++)
  retryTimer = setTimeout(() => { retryTimer = null; connect() }, delay)
}

function send(msg: Record<string, unknown>) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false
  ws.send(JSON.stringify(msg))
  return true
}

export function useOmnod() {
  if (!started && typeof window !== 'undefined') {
    started = true
    connect()
    // Phones freeze background tabs; reconnect at once when the page comes back.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (!ws) { if (retryTimer) { clearTimeout(retryTimer); retryTimer = null } retry = 0; connect() }
        state.themeTick++
      }
    })
    window.addEventListener('focus', () => { state.themeTick++ })
    window.addEventListener('beforeunload', guardUnload)
  }
  return {
    state: readonly(state) as Readonly<State>,
    send,
    prompt: (text: string, attachments: string[] = []) => {
      lastPrompt = { text, files: [...attachments] }
      return send(attachments.length ? { t: 'prompt', text, attachments } : { t: 'prompt', text })
    },
    setMode: (mode: string) => send({ t: 'mode', mode }),
    setModel: (model: string) => send({ t: 'model', model }),
    setAllowAll: (on: boolean) => send({ t: 'allow_all', on }),
    stop: () => send({ t: 'stop' }),
    open: (path: string) => send({ t: 'open', path }),
    /** E02-REQ-11: a new folder in the projects root, with git, opened; a refusal lands in `createError`. */
    createProject: (name: string) => { state.createError = null; return send({ t: 'create_project', name }) },
    clearCreateError: () => { state.createError = null },
    allow: (id: string) => send({ t: 'allow', id }),
    deny: (id: string) => send({ t: 'deny', id }),
    answer: (id: string, answers: Record<string, string>) => send({ t: 'answer', id, answers }),
    restart: () => send({ t: 'restart' }),
    resume: (id: string) => send({ t: 'resume', id }),
    newSession: () => send({ t: 'new_session' }),
    recheck: () => send({ t: 'recheck' }),
    /**
     * E02-REQ-03: the server sends the file's copies now and whenever it changes. With `at` (a
     * change card's moment, story 2.4) it sends that moment's copies once instead.
     */
    openDiff: (path: string, at?: ChangeMoment | null) => {
      const moment = at && (at.staged || at.working) ? { ...at } : null
      if (state.diffPath !== path || !sameMoment(state.diffAt, moment)) state.diff = null
      state.diffPath = path
      state.diffAt = moment
      send({ t: 'diff', path, ...(moment ? { at: moment } : {}) })
    },
    closeDiff: () => {
      if (state.diffPath === null) return
      state.diffPath = null
      state.diffAt = null
      state.diff = null
      send({ t: 'diff_close' })
    },
    /** E03-REQ-01: lists one project folder ('' is the project) into `tree`. */
    listDir: (dir: string) => send({ t: 'ls', dir }),
    /** Opens or closes a folder of the Files sheet; opening lists it afresh. */
    toggleDir: (dir: string) => {
      if (state.expanded[dir]) { delete state.expanded[dir]; return }
      state.expanded[dir] = true
      send({ t: 'ls', dir })
    },
    /** E03-REQ-02/03: shows a file in the file view, with a tab; the server resends it when it changes. */
    showFile: (path: string) => {
      if (!state.openFiles.includes(path)) state.openFiles.push(path)
      if (state.filePath === path) return
      state.file = null
      state.filePath = path
      send({ t: 'read', path })
    },
    /** The file view closed (its tabs stay). */
    hideFile: () => {
      if (state.filePath === null) return
      state.filePath = null
      state.file = null
      send({ t: 'read_close' })
    },
    /** Closes a tab; returns the tab to show in its place (the next one, else the one before), or null. */
    closeFile: (path: string): string | null => {
      const i = state.openFiles.indexOf(path)
      if (i === -1) return state.filePath
      state.openFiles.splice(i, 1)
      if (state.filePath !== path) return state.filePath
      return state.openFiles[i] ?? state.openFiles[i - 1] ?? null
    },
    clearNotice: () => { state.notice = '' },
    /** Story 3.3 ✎: the showing file becomes editable, from its text on disk (or the draft kept). */
    startEdit: (path: string): boolean => {
      const d = state.drafts[path]
      if (d) { d.editing = true; return true }
      const f = state.file
      if (!f || f.path !== path || f.text === null || !f.hash) return false
      const text = editorText(f.text)
      state.drafts[path] = { path, base: f.hash, eol: f.eol ?? 'lf', original: text, text, editing: true, saving: false, diskChanged: false, conflict: null }
      return true
    },
    /** The editor's text, as typed. */
    setDraftText: (path: string, text: string) => {
      const d = state.drafts[path]
      if (d && d.text !== text) d.text = text
    },
    /** ✕ while editing: stops editing; unsaved edits stay (the tab is marked). An unchanged draft goes. */
    stopEdit: (path: string) => {
      const d = state.drafts[path]
      if (!d) return
      if (isDirty(d) || d.conflict) d.editing = false
      else delete state.drafts[path]
    },
    /** Drops the draft: the file view shows the file on disk again. */
    discardDraft: (path: string) => { delete state.drafts[path] },
    /** E03-REQ-06: saves the draft, checked against the text it started from (INV-4). */
    save: (path: string): Promise<SaveReply> => {
      const d = state.drafts[path]
      return d ? saveDraft(path, d.base, !!d.keep) : Promise.resolve({ ok: false })
    },
    /** Conflict: Keep mine writes the user's text over the version shown, checked against that version. */
    keepMine: (path: string): Promise<SaveReply> => {
      const d = state.drafts[path]
      return d?.conflict ? saveDraft(path, d.conflict.hash, true) : Promise.resolve({ ok: false })
    },
    /** Conflict: Take Claude's drops the user's draft. */
    takeTheirs: (path: string) => { delete state.drafts[path] },
    /** Conflict: Back to editing keeps the draft; its base becomes the version shown. */
    backToEditing: (path: string) => {
      const d = state.drafts[path]
      if (!d?.conflict) return
      d.base = d.conflict.hash
      d.original = editorText(d.conflict.text)
      // A version that can't be shown or edited (binary, too large, mixed, gone): Save keeps mine over it.
      d.keep = d.conflict.text === null
      d.conflict = null
      d.diskChanged = false
      d.editing = true
    },
    /** Story 3.2: the Files sheet's name box; kept while the sheet is closed. */
    setNameQuery: (q: string) => { state.find.nameQuery = q },
    /** The Search sheet's box; kept while the sheet is closed. */
    setFindQuery: (q: string) => { state.find.query = q },
    /** The `.*` Pattern and `Aa` Match case toggles, the Search sheet's and the name box's, kept on the phone. */
    setFindOption: (k: 'regex' | 'matchCase' | 'nameRegex' | 'nameMatchCase', on: boolean) => {
      state.find[k] = on
      if (k === 'regex' || k === 'matchCase') saveOptions(FIND_OPTIONS_KEY, { regex: state.find.regex, matchCase: state.find.matchCase })
      else saveOptions(NAME_OPTIONS_KEY, { regex: state.find.nameRegex, matchCase: state.find.nameMatchCase })
    },
    /** Folds every listed file's lines away (`paths`), or unfolds them all (null). */
    foldAll: (paths: string[] | null) => {
      state.find.folded = paths ? Object.fromEntries(paths.map(p => [p, true as const])) : {}
    },
    /** Folds a result file's lines away, or back. */
    toggleFold: (path: string) => {
      if (state.find.folded[path]) delete state.find.folded[path]
      else state.find.folded[path] = true
    },
    /** The project's file list for name find; `force` fetches it afresh. */
    loadFindFiles,
    /**
     * E03-REQ-05: searches the project's text for `q` as typed; the reply lands in `find.text`.
     * Empty or space-only text searches nothing and clears the results.
     */
    searchText: (q: string) => {
      const id = ++searchRid
      if (!q.trim()) { state.find.text = null; state.find.searching = null; return false }
      if (!send({ t: 'search', q, rid: id, regex: state.find.regex, matchCase: state.find.matchCase })) { state.find.searching = null; return false }
      state.find.searching = q
      return true
    },
    /**
     * E02-REQ-05..09: accepts or rejects the open diff's file or one change in it, with the hashes
     * of the copies on screen (INV-4). A stale refusal brings the new diff and a short notice.
     */
    nod: (n: Nod): Promise<NodReply> => {
      const d = state.diff
      if (!d || !state.diffPath || d.path !== state.diffPath || !d.stagedHash || !d.workingHash) return Promise.resolve({ ok: false })
      return request({ t: 'nod', path: d.path, ...n, stagedHash: d.stagedHash, workingHash: d.workingHash })
    },
    /** Q1a: puts a rejected change back, while the server still has it and the file is unchanged. */
    undo: (): Promise<NodReply> => {
      const u = state.undo
      if (!u) return Promise.resolve({ ok: false })
      showUndo(null)
      return request({ t: 'undo', token: u.token })
    },
    dismissUndo: () => showUndo(null),
    /** How many files of the showing project have unsaved edits (a project switch asks first). */
    dirtyCount,
    /** A short line in the toast, as the nods' notes. */
    note: (text: string) => showNodNote(text),
  }
}
