// Chat text size: the clamp and the saved value. Pure, so it is unit-tested.
export const CHAT_SCALE_MIN = 0.8
export const CHAT_SCALE_MAX = 2
export const CHAT_SCALE_STEP = 0.1
export const CHAT_SCALE_KEY = 'omnod.chatScale'

/** Keeps a scale within 0.8 to 2.0, rounded to hundredths; anything not a number is 1. */
export function clampScale(v: unknown): number {
  const n = typeof v === 'string' ? Number.parseFloat(v) : typeof v === 'number' ? v : Number.NaN
  if (!Number.isFinite(n)) return 1
  return Math.round(Math.min(CHAT_SCALE_MAX, Math.max(CHAT_SCALE_MIN, n)) * 100) / 100
}

/** One button step up or down, landing on the 0.1 grid. */
export function stepScale(v: number, dir: 1 | -1): number {
  return clampScale(Math.round((v + dir * CHAT_SCALE_STEP) * 10) / 10)
}

type Store = Pick<Storage, 'getItem' | 'setItem'> | null | undefined

export function loadScale(store: Store): number {
  try { return clampScale(store?.getItem(CHAT_SCALE_KEY) ?? 1) } catch { return 1 }
}

export function saveScale(store: Store, v: number): number {
  const c = clampScale(v)
  try { store?.setItem(CHAT_SCALE_KEY, String(c)) } catch { /* private mode */ }
  return c
}

export const scalePercent = (v: number) => `${Math.round(clampScale(v) * 100)}%`
