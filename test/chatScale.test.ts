import { describe, expect, it } from 'vitest'
import { CHAT_SCALE_KEY, clampScale, loadScale, saveScale, scalePercent, stepScale } from '../app/utils/chatScale'

function memory(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, m }
}

describe('chat text size', () => {
  it('clamps to 0.8 to 2.0 and treats junk as 1', () => {
    expect(clampScale(0.5)).toBe(0.8)
    expect(clampScale(3)).toBe(2)
    expect(clampScale(1.234)).toBe(1.23)
    expect(clampScale('1.5')).toBe(1.5)
    expect(clampScale('abc')).toBe(1)
    expect(clampScale(Number.NaN)).toBe(1)
    expect(clampScale(Infinity)).toBe(1)
    expect(clampScale(null)).toBe(1)
  })

  it('steps by 0.1 on the grid and stops at the ends', () => {
    expect(stepScale(1, 1)).toBe(1.1)
    expect(stepScale(1.23, 1)).toBe(1.3)
    expect(stepScale(0.8, -1)).toBe(0.8)
    expect(stepScale(2, 1)).toBe(2)
  })

  it('saves clamped and loads back; missing, broken or throwing storage gives 1', () => {
    const s = memory()
    expect(loadScale(s)).toBe(1)
    expect(saveScale(s, 5)).toBe(2)
    expect(s.m.get(CHAT_SCALE_KEY)).toBe('2')
    expect(loadScale(s)).toBe(2)
    expect(loadScale(memory({ [CHAT_SCALE_KEY]: 'x' }))).toBe(1)
    expect(loadScale(null)).toBe(1)
    const throwing = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    expect(loadScale(throwing)).toBe(1)
    expect(saveScale(throwing, 1.5)).toBe(1.5)
  })

  it('shows the size as a percentage', () => {
    expect(scalePercent(1)).toBe('100%')
    expect(scalePercent(1.25)).toBe('125%')
  })
})
