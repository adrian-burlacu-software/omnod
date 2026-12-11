// "Keep screen on": holds a screen wake lock while the setting is on and Omnod is visible.
// The browser drops the lock whenever the page is hidden, so it is taken again on return.
import { reactive, readonly } from 'vue'

const KEY = 'omnod.keepAwake'
const state = reactive({ on: false, supported: false, held: false })
let lock: WakeLockSentinel | null = null
let started = false

async function acquire() {
  if (!state.on || !state.supported || lock || document.visibilityState !== 'visible') return
  try {
    lock = await navigator.wakeLock.request('screen')
    state.held = true
    lock.addEventListener('release', () => { lock = null; state.held = false })
  } catch {
    state.held = false
  }
}

async function release() {
  const l = lock
  lock = null
  state.held = false
  try { await l?.release() } catch { /* already released */ }
}

function set(on: boolean) {
  state.on = on
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* private mode */ }
  if (on) acquire()
  else release()
}

export function useKeepAwake() {
  if (!started && typeof window !== 'undefined') {
    started = true
    state.supported = 'wakeLock' in navigator && window.isSecureContext
    try { state.on = localStorage.getItem(KEY) === '1' } catch { state.on = false }
    document.addEventListener('visibilitychange', acquire)
    acquire()
  }
  return { state: readonly(state), set }
}
