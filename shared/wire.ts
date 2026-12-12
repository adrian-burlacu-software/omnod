// The messages between the server and the phone, declared once for both sides. Types only: no
// runtime code, no Node and no browser APIs. Where a flag is only ever set, it is `true` (absent
// otherwise), as the server sends it.

/** Whether the agent can work: installed and signed in. */
export type AgentState = 'ready' | 'signed-out' | 'not-found' | 'unknown'

export interface QuestionOption { label: string, description?: string }
export interface Question { question: string, header?: string, options: QuestionOption[], multiSelect?: boolean }

export interface AgentCommand { name: string, description: string, argumentHint: string }
export interface AgentModel { value: string, displayName: string, description: string }

/** What the agent pop-over shows. */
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

/**
 * A change card's moment (E02-REQ-13): the git objects of the staged and the working text the
 * card counted. No `staged`: the file was new (empty text); no `working`: it was deleted.
 */
export interface ChangeSnapshot { staged?: string, working?: string }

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

/** Messages a session emits on 'wire'; the WebSocket relays them unchanged. */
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

/** A session Omnod started in a project (E01-REQ-17). Times are ms since the epoch. */
export interface SessionEntry {
  id: string
  started: number
  lastActive: number
  /** the first user prompt, first line, about 60 characters */
  label: string
  /** the agent no longer has it ("This session can't be resumed") */
  gone?: boolean
}

// ---- Changes and diffs (E02) ----

/** `added`: a new file git does not track yet. `deleted`: the working file is gone. */
export type ChangeStatus = 'modified' | 'added' | 'deleted'

/** A file whose working copy differs from git's staged copy (E02-REQ-01). */
export interface ChangedFile {
  path: string
  status: ChangeStatus
  add: number
  del: number
  /** binary or too large: no counts, no diff */
  binary?: true
  /** it changed at the last poll */
  changing?: true
  /** the user's own hand edit that could not be staged on its own (story 3.3): tagged "yours" */
  yours?: true
}

/**
 * What the phone's Changes sheet shows. `repo: false`: the project is not in a git repository.
 * `tooMany`: git's status was over the cap, so nothing is listed.
 */
export interface ChangesState { repo: boolean, files: ChangedFile[], tooMany?: true }

export interface DiffMessage {
  t: 'diff'
  path: string
  status: ChangeStatus | 'clean'
  /** git's staged copy ('' for a new file); null with `binary` */
  staged: string | null
  /** the working file; null when it is deleted, or with `binary` */
  working: string | null
  binary?: true
  /** no diff to show, and why ("Not a git repository") */
  note?: string
  /**
   * INV-4: what the phone was shown, echoed back with every nod: the index entry (`mode:oid`, or
   * `none`) and the working file. Absent with `note`.
   */
  stagedHash?: string
  workingHash?: string
  /** a change card's moment (story 2.4): read-only history, never nodded, never resent */
  then?: true
  /** with `then`: the moment's ids, echoed so the phone shows only the moment it asked for */
  at?: ChangeSnapshot
  /** with `then`: the moment is the same as now (index entry and working file), so the phone opens the live diff */
  current?: true
}

/** One change as the diff view has it (a `@codemirror/merge` chunk's ranges). */
export interface ChunkRange { fromA: number, toA: number, fromB: number, toB: number }

/** The reply to a nod or an undo (E02-REQ-05..10). */
export interface NodResult {
  ok: boolean
  message?: string
  /** refused because the file changed since the phone's diff */
  stale?: true
  /** a reject's undo: valid for a few seconds */
  undo?: { token: string, what: string }
}

// ---- Files, search and hand edits (E03) ----

export type EntryKind = 'dir' | 'file' | 'link-out'
/** One entry of a project folder (E03-REQ-01). `link-out`: a link out of the project, never opened. */
export interface TreeEntry { name: string, kind: EntryKind }

/** One folder's listing for the Files sheet; `error` in words when it cannot be listed. */
export interface LsMessage { t: 'ls', dir: string, project: string, entries?: TreeEntry[], error?: string }

export type Eol = 'lf' | 'crlf'

/** One file for the file view: its text, or why there is none. */
export interface ReadMessage {
  t: 'read'
  path: string
  /** null with `binary`, `deleted` or `note` */
  text: string | null
  /** too large or with a NUL byte, as the diffs */
  binary?: true
  deleted?: true
  /** not shown, and why ("Outside the project") */
  note?: string
  /**
   * Story 3.3: the hash of the bytes read, the base a save is checked against (INV-4), and the
   * file's line ending. Only on text Omnod can write back byte for byte: without it, read-only.
   */
  hash?: string
  eol?: Eol
  /** shown, but not editable, and why ("Mixed line endings: read-only here") */
  readonly?: string
}

/** One matching line of a text search (E03-REQ-05): 1-based `line`, the line cut around the match. */
export interface SearchHit { path: string, line: number, text: string }
/**
 * `capped`: more lines matched than are listed. `stopped`: the search ran out of time or bytes.
 * `invalid`: Pattern was on and git refused the expression ("Not a valid pattern"). `failed`: git
 * stopped with an error and found nothing ("Search failed").
 */
export interface SearchResult { hits: SearchHit[], capped: boolean, stopped: boolean, invalid?: true, failed?: true }

/** The reply to a hand edit's save (story 3.3, E03-REQ-06..08). */
export interface SaveResult {
  ok: boolean
  /** the saved bytes' hash: the next save's base */
  hash?: string
  /** refused: the file changed since `base`. `text` is the disk's version (null: binary or too large) */
  conflict?: { text: string | null, hash: string }
  /** refused: the file is gone since `base` */
  deleted?: true
  message?: string
  /** saved, but the edit could not be staged on its own: it stays in Changes, tagged "yours" */
  yours?: true
  /** saved, but the bytes were already those: nothing written, nothing for the agent to hear */
  changed?: false
}
