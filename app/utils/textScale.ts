// Text sizes, one per kind (the user, 2026-12-12): chat, code (the file view and the diff share it)
// and lists (Files, Search, Changes, Sessions, Projects). Settings never zooms. The clamp, the keys
// and the saved values are pure, so they are unit-tested.
export type ScaleKind = 'chat' | 'code' | 'lists'
export const SCALE_KINDS: readonly ScaleKind[] = ['chat', 'code', 'lists']

export const SCALE_MIN = 0.8
export const SCALE_MAX = 2
export const SCALE_STEP = 0.1

/** Where each size is kept on the phone; the chat's is the key it always had, so its size survives. */
export const SCALE_KEYS: Readonly<Record<ScaleKind, string>> = {
  chat: 'omnod.chatScale',
  code: 'omnod.codeScale',
  lists: 'omnod.listScale',
}

/** The CSS variable on `<html>` that each kind's text reads. */
export const SCALE_VARS: Readonly<Record<ScaleKind, string>> = {
  chat: '--chat-scale',
  code: '--code-scale',
  lists: '--list-scale',
}

/** Keeps a scale within 0.8 to 2.0, rounded to hundredths; anything not a number is 1. */
export function clampScale(v: unknown): number {
  const n = typeof v === 'string' ? Number.parseFloat(v) : typeof v === 'number' ? v : Number.NaN
  if (!Number.isFinite(n)) return 1
  return Math.round(Math.min(SCALE_MAX, Math.max(SCALE_MIN, n)) * 100) / 100
}

/** One button step up or down, landing on the 0.1 grid. */
export function stepScale(v: number, dir: 1 | -1): number {
  return clampScale(Math.round((v + dir * SCALE_STEP) * 10) / 10)
}

type Store = Pick<Storage, 'getItem' | 'setItem'> | null | undefined

/** The kept size of one kind; missing, broken or unavailable storage gives 1 (no error). */
export function loadScale(store: Store, kind: ScaleKind): number {
  try { return clampScale(store?.getItem(SCALE_KEYS[kind]) ?? 1) } catch { return 1 }
}

/** Keeps the size of one kind, clamped; returns what was kept. */
export function saveScale(store: Store, kind: ScaleKind, v: number): number {
  const c = clampScale(v)
  try { store?.setItem(SCALE_KEYS[kind], String(c)) } catch { /* private mode */ }
  return c
}

export const scalePercent = (v: number) => `${Math.round(clampScale(v) * 100)}%`
