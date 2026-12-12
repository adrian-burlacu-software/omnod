// How code reads in the file view and the diff (Settings, "Code"): wrapped lines and line numbers,
// wrap on and numbers off at first (the user, 2026-12-12), kept on the phone. One shared state, so
// an open file view and an open diff change at once when a switch is flipped.
import { reactive, readonly } from 'vue'
import type { CodeViewOptions } from '../utils/editor'

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** Where the switches are kept on the phone. */
export const CODE_VIEW_KEY = 'omnod.codeView'
export const CODE_VIEW_DEFAULTS: CodeViewOptions = { wrap: true, numbers: false }

/** The saved switches; anything missing, broken or unreadable is the default. */
export function loadCodeView(store: Store | null): CodeViewOptions {
  try {
    const v = JSON.parse(store?.getItem(CODE_VIEW_KEY) ?? 'null')
    return { wrap: v?.wrap !== false, numbers: v?.numbers === true }
  } catch {
    return { ...CODE_VIEW_DEFAULTS }
  }
}

export function saveCodeView(store: Store | null, o: CodeViewOptions) {
  try { store?.setItem(CODE_VIEW_KEY, JSON.stringify({ wrap: o.wrap, numbers: o.numbers })) } catch { /* private mode: not kept */ }
}

const state = reactive<CodeViewOptions>({ ...CODE_VIEW_DEFAULTS })
let started = false
const store = (): Store | null => { try { return globalThis.localStorage ?? null } catch { return null } }

function set(o: Partial<CodeViewOptions>) {
  if (o.wrap !== undefined) state.wrap = o.wrap
  if (o.numbers !== undefined) state.numbers = o.numbers
  saveCodeView(store(), state)
}

export function useCodeView() {
  if (!started) {
    started = true
    Object.assign(state, loadCodeView(store()))
  }
  return {
    state: readonly(state),
    setWrap: (on: boolean) => set({ wrap: on }),
    setNumbers: (on: boolean) => set({ numbers: on }),
  }
}
