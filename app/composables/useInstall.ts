// "Add to home screen": keeps the browser's install offer (beforeinstallprompt) so a button can use it.
import { reactive, readonly } from 'vue'

interface InstallPrompt extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const state = reactive({ canPrompt: false, installed: false, swError: '' })
let offer: InstallPrompt | null = null
let started = false

function standalone() {
  return ['fullscreen', 'standalone', 'minimal-ui'].some(m => matchMedia(`(display-mode: ${m})`).matches)
}

/** Called once from a client plugin, before the browser fires its install offer. */
export function startInstallWatch() {
  if (started || typeof window === 'undefined') return
  started = true
  state.installed = standalone()
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    offer = e as InstallPrompt
    state.canPrompt = true
  })
  window.addEventListener('appinstalled', () => {
    offer = null
    state.canPrompt = false
    state.installed = true
  })
}

/** Registers the network-only service worker (installability only). */
export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !window.isSecureContext) return
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((e: unknown) => {
    state.swError = e instanceof Error ? e.message : String(e)
  })
}

/** Shows the browser's own install dialog. Returns false when the browser offered none. */
async function install(): Promise<boolean> {
  if (!offer) return false
  const o = offer
  offer = null
  state.canPrompt = false
  try {
    await o.prompt()
    const { outcome } = await o.userChoice
    if (outcome === 'accepted') state.installed = true
  } catch { /* dialog failed: the menu route still works */ }
  return true
}

export function useInstall() {
  startInstallWatch()
  return { state: readonly(state), install }
}
