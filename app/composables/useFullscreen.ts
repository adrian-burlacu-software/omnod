// "Full screen": hides the browser's bars with the Fullscreen API. Browsers only allow it from a tap
// and drop it on reload or Android back, so while the setting is on, the next tap re-enters it.
import { reactive, readonly } from 'vue'

const KEY = 'omnod.fullscreen'
const state = reactive({ on: false, supported: false, active: false })
let started = false

const root = () => document.documentElement

async function enter() {
  if (!state.supported || document.fullscreenElement) return
  try { await root().requestFullscreen({ navigationUI: 'hide' }) } catch { /* needs a tap; next one retries */ }
}

async function leave() {
  if (!document.fullscreenElement) return
  try { await document.exitFullscreen() } catch { /* already out */ }
}

function set(on: boolean) {
  state.on = on
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* private mode */ }
  if (on) enter()
  else leave()
}

export function useFullscreen() {
  if (!started && typeof window !== 'undefined') {
    started = true
    state.supported = !!root().requestFullscreen && document.fullscreenEnabled !== false
    try { state.on = localStorage.getItem(KEY) === '1' } catch { state.on = false }
    state.active = !!document.fullscreenElement
    document.addEventListener('fullscreenchange', () => { state.active = !!document.fullscreenElement })
    // Re-enter on the next tap after a reload or after back took the page out of full screen.
    document.addEventListener('pointerup', () => { if (state.on && !document.fullscreenElement) enter() }, { capture: true })
  }
  return { state: readonly(state), set }
}
