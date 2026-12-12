// The text sizes (chat, code, lists), shared by the pinch on each screen (usePinch) and the A− / A+
// rows in Settings. Each sets its own variable on the page root (`--chat-scale`, `--code-scale`,
// `--list-scale`); only that kind's text reads it.
import { reactive, readonly } from 'vue'
import { clampScale, loadScale, saveScale, SCALE_KINDS, SCALE_VARS, stepScale, type ScaleKind } from '~/utils/textScale'

const states: Record<ScaleKind, { scale: number }> = {
  chat: reactive({ scale: 1 }),
  code: reactive({ scale: 1 }),
  lists: reactive({ scale: 1 }),
}
let started = false
const store = () => { try { return window.localStorage } catch { return null } }

function apply(kind: ScaleKind, v: number) {
  states[kind].scale = clampScale(v)
  document.documentElement.style.setProperty(SCALE_VARS[kind], String(states[kind].scale))
}

function start() {
  if (started || typeof window === 'undefined') return
  started = true
  for (const k of SCALE_KINDS) apply(k, loadScale(store(), k))
}

export interface TextScale {
  state: { readonly scale: number }
  /** Sets the scale; `persist: false` while a pinch is still moving. */
  set: (v: number, persist?: boolean) => void
  bigger: () => void
  smaller: () => void
  reset: () => void
}

/** One kind's text size (all three are loaded from the phone on first use). */
export function useTextScale(kind: ScaleKind = 'chat'): TextScale {
  start()
  const state = states[kind]
  const set = (v: number, persist = true) => {
    apply(kind, v)
    if (persist) saveScale(store(), kind, state.scale)
  }
  return {
    state: readonly(state),
    set,
    bigger: () => set(stepScale(state.scale, 1)),
    smaller: () => set(stepScale(state.scale, -1)),
    reset: () => set(1),
  }
}
