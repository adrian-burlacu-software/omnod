// Maps raw Claude Code stream-json lines to small UI events. Pure: no I/O, no state.
import { looksSignedOut } from './claude'

export interface QuestionOption { label: string, description?: string }
export interface Question { question: string, header?: string, options: QuestionOption[], multiSelect?: boolean }

export interface AgentCommand { name: string, description: string, argumentHint: string }
export interface AgentModel { value: string, displayName: string, description: string }

export type UiEvent =
  | { type: 'init', sessionId?: string, model?: string, mode?: string }
  | { type: 'mode', mode: string }
  | { type: 'init_info', commands: AgentCommand[], models: AgentModel[], mode?: string }
  | { type: 'control_result', requestId: string, ok: boolean, error?: string, value?: string }
  | { type: 'cancel', requestId: string }
  | { type: 'text_start' }
  | { type: 'delta', text: string }
  | { type: 'text', text: string }
  | { type: 'tool', id: string, name: string, step: string }
  | { type: 'permission', requestId: string, tool: string, toolName: string, summary: string, input: Record<string, unknown> }
  | { type: 'question', requestId: string, questions: Question[], input: Record<string, unknown> }
  | { type: 'unsupported_request', requestId: string }
  | { type: 'result', outcome: 'ok' | 'stopped' | 'error' | 'gone', message?: string, fallback?: 'stopped' | 'error' }
  | { type: 'signed_out' }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const base = (p: string) => p.replace(/\/+$/, '').split('/').pop() || p
const clip = (v: unknown, max: number) => str(v).slice(0, max)
const firstLine = (s: string, max = 80) => {
  const l = (s.split('\n')[0] ?? '').trim()
  return l.length > max ? l.slice(0, max - 1) + '…' : l
}

/** A short, plain detail for a tool call: `ls`, `hello.txt`, `*.ts`. */
export function toolDetail(name: string, input: unknown): string {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  switch (name) {
    case 'Bash': return firstLine(str(i.command))
    case 'Read': case 'Write': case 'Edit': case 'MultiEdit': case 'NotebookEdit':
      return base(str(i.file_path) || str(i.notebook_path))
    case 'Glob': case 'Grep': return firstLine(str(i.pattern))
    case 'WebFetch': return firstLine(str(i.url))
    case 'WebSearch': return firstLine(str(i.query))
    case 'Task': case 'Agent': return firstLine(str(i.description))
    case 'TodoWrite': return ''
    default: {
      const f = str(i.file_path) || str(i.path)
      return f ? base(f) : ''
    }
  }
}

export const stepText = (name: string, input: unknown) => {
  const d = toolDetail(name, input)
  return d ? `▸ ${name} ${d}` : `▸ ${name}`
}

/** One parsed stream-json object in, zero or more UI events out. */
export function normalize(msg: unknown): UiEvent[] {
  if (!msg || typeof msg !== 'object') return []
  const m = msg as Record<string, any>
  // Subagent chatter is not shown in the alpha; control requests carry no parent id.
  if (m.parent_tool_use_id && m.type !== 'control_request') return []

  switch (m.type) {
    case 'system':
      if (m.subtype === 'init') {
        const ev: UiEvent = { type: 'init', sessionId: str(m.session_id) || undefined, model: str(m.model) || undefined }
        if (str(m.permissionMode)) ev.mode = clip(m.permissionMode, 40)
        return [ev]
      }
      // A status line carries the mode the CLI is now in (after set_permission_mode, or its own change).
      if (m.subtype === 'status' && str(m.permissionMode)) return [{ type: 'mode', mode: clip(m.permissionMode, 40) }]
      return []

    case 'control_response':
      return controlResponse(m.response)

    case 'control_cancel_request': {
      const requestId = str(m.request_id)
      return requestId ? [{ type: 'cancel', requestId }] : []
    }

    case 'stream_event': {
      const e = m.event || {}
      if (e.type === 'content_block_start' && e.content_block?.type === 'text') return [{ type: 'text_start' }]
      if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta' && typeof e.delta.text === 'string')
        return [{ type: 'delta', text: e.delta.text }]
      return []
    }

    case 'assistant': {
      const out: UiEvent[] = []
      const msgObj = m.message || {}
      const synthetic = msgObj.model === '<synthetic>' || !!m.error
      for (const b of Array.isArray(msgObj.content) ? msgObj.content : []) {
        if (b?.type === 'text' && typeof b.text === 'string') {
          if (synthetic && looksSignedOut(b.text)) out.push({ type: 'signed_out' })
          out.push({ type: 'text', text: b.text })
        } else if (b?.type === 'tool_use' && typeof b.name === 'string') {
          out.push({ type: 'tool', id: str(b.id), name: b.name, step: stepText(b.name, b.input) })
        }
      }
      return out
    }

    case 'control_request': {
      const r = m.request || {}
      const requestId = str(m.request_id)
      if (!requestId) return []
      if (r.subtype !== 'can_use_tool') return [{ type: 'unsupported_request', requestId }]
      const input = (r.input && typeof r.input === 'object' ? r.input : {}) as Record<string, unknown>
      if (r.tool_name === 'AskUserQuestion') {
        const qs = Array.isArray(input.questions) ? input.questions : []
        const questions: Question[] = qs
          .filter((q: any) => q && typeof q.question === 'string')
          .map((q: any) => ({
            question: q.question,
            header: typeof q.header === 'string' ? q.header : undefined,
            multiSelect: !!q.multiSelect,
            options: (Array.isArray(q.options) ? q.options : [])
              .filter((o: any) => o && typeof o.label === 'string')
              .map((o: any) => ({ label: o.label, description: typeof o.description === 'string' ? o.description : undefined })),
          }))
        return [{ type: 'question', requestId, questions, input }]
      }
      const tool = str(r.display_name) || str(r.tool_name) || 'a tool'
      const summary = toolDetail(str(r.tool_name), input) || firstLine(str(r.description))
      return [{ type: 'permission', requestId, tool, toolName: str(r.tool_name), summary, input }]
    }

    case 'result': {
      const errors = Array.isArray(m.errors) ? m.errors.filter((e: unknown) => typeof e === 'string').join('; ') : ''
      const text = str(m.result) || errors
      // `--resume` of a session the agent no longer has (checked live, Claude Code 2.1.345): an error
      // result whose `errors` (never the reply text) name it. Only a candidate: the session decides,
      // from whether it resumed and ran no turn yet, and otherwise applies `fallback`.
      const failed = m.is_error === true || m.subtype === 'error_during_execution'
      if (failed && /No conversation found with session ID/i.test(errors)) {
        const fallback = m.subtype === 'error_during_execution' ? 'stopped' : 'error'
        return [{ type: 'result', outcome: 'gone', message: errors.slice(0, 300), fallback }]
      }
      if (looksSignedOut(text)) return [{ type: 'signed_out' }, { type: 'result', outcome: 'error', message: text }]
      // Stopped if Omnod interrupted the turn (the session knows); otherwise a real failure.
      if (m.subtype === 'error_during_execution') return [{ type: 'result', outcome: 'stopped', message: text || undefined }]
      if (m.is_error || (m.subtype && m.subtype !== 'success'))
        return [{ type: 'result', outcome: 'error', message: text || String(m.subtype || 'error') }]
      return [{ type: 'result', outcome: 'ok' }]
    }

    default:
      return []
  }
}

/**
 * INV-6: from the initialize response keep only `commands`, `models` and `current_permission_mode`,
 * each reduced to the fields Omnod shows. `account` and everything else is never read further.
 */
function controlResponse(r: unknown): UiEvent[] {
  if (!r || typeof r !== 'object') return []
  const res = r as Record<string, any>
  const requestId = str(res.request_id)
  if (!requestId) return []
  const ok = res.subtype === 'success'
  const body = (res.response && typeof res.response === 'object' ? res.response : {}) as Record<string, any>
  if (requestId === 'init' && ok) {
    const commands: AgentCommand[] = (Array.isArray(body.commands) ? body.commands : [])
      .filter((c: any) => c && typeof c.name === 'string' && c.name)
      .slice(0, 500)
      .map((c: any) => ({ name: clip(c.name, 100), description: clip(c.description, 300), argumentHint: clip(c.argumentHint, 100) }))
    const models: AgentModel[] = (Array.isArray(body.models) ? body.models : [])
      .filter((x: any) => x && typeof x.value === 'string' && x.value)
      .slice(0, 100)
      .map((x: any) => ({ value: clip(x.value, 100), displayName: clip(x.displayName, 100) || clip(x.value, 100), description: clip(x.description, 300) }))
    const ev: UiEvent = { type: 'init_info', commands, models }
    if (str(body.current_permission_mode)) ev.mode = clip(body.current_permission_mode, 40)
    return [ev]
  }
  const out: UiEvent = { type: 'control_result', requestId, ok }
  if (!ok) out.error = clip(res.error, 300) || 'The agent refused this.'
  // set_permission_mode answers {mode}, set_model answers {model} (the resolved model id).
  const value = str(body.mode) || str(body.model)
  if (ok && value) out.value = value.slice(0, 100)
  return [out]
}

/** Parses one stdout line; malformed lines give null and are skipped. */
export function parseLine(line: string): unknown | null {
  const t = line.trim()
  if (!t || t[0] !== '{') return null
  try {
    return JSON.parse(t)
  } catch {
    return null
  }
}
