// Chat text size, shared by the pinch in the stream and the A− / A+ buttons in Settings.
// Sets `--chat-scale` on the page root; only the stream's text reads it.
import { reactive, readonly } from 'vue'
import { clampScale, loadScale, saveScale, stepScale } from '~/utils/chatScale'

const state = reactive({ scale: 1 })
let started = false
const store = () => { try { return window.localStorage } catch { return null } }

function apply(v: number) {
  state.scale = clampScale(v)
  document.documentElement.style.setProperty('--chat-scale', String(state.scale))
}

/** Sets the scale; `persist: false` while a pinch is still moving. */
function set(v: number, persist = true) {
  apply(v)
  if (persist) saveScale(store(), state.scale)
}

export function useChatScale() {
  if (!started && typeof window !== 'undefined') {
    started = true
    apply(loadScale(store()))
  }
  return {
    state: readonly(state),
    set,
    bigger: () => set(stepScale(state.scale, 1)),
    smaller: () => set(stepScale(state.scale, -1)),
    reset: () => set(1),
  }
}
