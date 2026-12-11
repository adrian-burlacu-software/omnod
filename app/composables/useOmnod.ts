// The WebSocket client: reconnects by itself and holds the reactive state the Chat surface renders.
import { reactive, readonly, shallowReactive } from 'vue'

/** 'checking' is the page's own state until the server's first hello. */
export type AgentState = 'ready' | 'signed-out' | 'not-found' | 'unknown' | 'checking'
export interface QuestionOption { label: string, description?: string }
export interface Question { question: string, header?: string, options: QuestionOption[], multiSelect?: boolean }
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
  notice: string
  announce: string
  themeTick: number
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
  notice: '',
  announce: '',
  themeTick: 0,
})

let ws: WebSocket | null = null
let retry = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null
let started = false
const byId = new Map<number, Item>()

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
  return c.kind === 'permission' ? `Claude wants to use ${c.tool}${c.summary ? ': ' + c.summary : ''}` : 'Claude has a question'
}

function onMessage(raw: string) {
  let m: any
  try { m = JSON.parse(raw) } catch { return }
  switch (m.t) {
    case 'hello':
      state.helloCount++
      state.agent = m.agent
      state.project = m.project
      setItems(m.items || [])
      state.cards = m.cards || []
      state.busy = !!m.busy
      state.ended = !!m.ended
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
    case 'error':
      state.notice = m.message
      say(m.message)
      break
    case 'theme':
      state.themeTick++
      break
  }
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
  }
  return {
    state: readonly(state) as Readonly<State>,
    send,
    prompt: (text: string) => send({ t: 'prompt', text }),
    open: (path: string) => send({ t: 'open', path }),
    allow: (id: string) => send({ t: 'allow', id }),
    deny: (id: string) => send({ t: 'deny', id }),
    answer: (id: string, answers: Record<string, string>) => send({ t: 'answer', id, answers }),
    restart: () => send({ t: 'restart' }),
    recheck: () => send({ t: 'recheck' }),
    clearNotice: () => { state.notice = '' },
  }
}
