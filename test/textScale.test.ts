import { describe, expect, it } from 'vitest'
import { clampScale, loadScale, saveScale, SCALE_KEYS, SCALE_VARS, scalePercent, stepScale } from '../app/utils/textScale'
import { PinchTracker } from '../app/utils/pinch'
import { DoubleTap } from '../app/utils/doubleTap'

function memory(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, m }
}

describe('text sizes', () => {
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

  it('keeps the chat its old key; code and lists have their own keys and variables', () => {
    expect(SCALE_KEYS).toEqual({ chat: 'omnod.chatScale', code: 'omnod.codeScale', lists: 'omnod.listScale' })
    expect(SCALE_VARS).toEqual({ chat: '--chat-scale', code: '--code-scale', lists: '--list-scale' })
    // A size kept before this change still loads as the chat's.
    expect(loadScale(memory({ 'omnod.chatScale': '1.4' }), 'chat')).toBe(1.4)
  })

  it('each kind is saved and loaded on its own', () => {
    const s = memory()
    expect(saveScale(s, 'code', 1.5)).toBe(1.5)
    expect(loadScale(s, 'code')).toBe(1.5)
    expect(loadScale(s, 'chat')).toBe(1)
    expect(loadScale(s, 'lists')).toBe(1)
    saveScale(s, 'lists', 0.9)
    expect(s.m.get('omnod.listScale')).toBe('0.9')
    expect(loadScale(s, 'code')).toBe(1.5)
  })

  it('saves clamped and loads back; missing, broken or throwing storage gives 1', () => {
    const s = memory()
    expect(loadScale(s, 'chat')).toBe(1)
    expect(saveScale(s, 'chat', 5)).toBe(2)
    expect(s.m.get(SCALE_KEYS.chat)).toBe('2')
    expect(loadScale(s, 'chat')).toBe(2)
    expect(loadScale(memory({ [SCALE_KEYS.code]: 'x' }), 'code')).toBe(1)
    expect(loadScale(null, 'lists')).toBe(1)
    const throwing = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    expect(loadScale(throwing, 'code')).toBe(1)
    expect(saveScale(throwing, 'code', 1.5)).toBe(1.5)
  })

  it('shows the size as a percentage', () => {
    expect(scalePercent(1)).toBe('100%')
    expect(scalePercent(1.25)).toBe('125%')
  })
})

describe('pinch', () => {
  it('scales by how far two fingers spread, clamped, and ends when one lifts', () => {
    const p = new PinchTracker()
    p.down(1, 100, 100, 1.2)
    expect(p.pinching).toBe(false)
    expect(p.move(1, 100, 120)).toBeNull() // one finger scrolls
    p.down(2, 100, 220, 1.2) // 100 px apart
    expect(p.pinching).toBe(true)
    expect(p.centre()).toEqual({ x: 100, y: 170 })
    expect(p.move(2, 100, 270)).toBe(1.8) // 150 px: 1.5 ×
    expect(p.move(2, 100, 520)).toBe(2) // clamped
    expect(p.move(2, 100, 125)).toBe(0.8)
    expect(p.move(9, 0, 0)).toBeNull() // not one of ours
    expect(p.up(1)).toBe(true)
    expect(p.pinching).toBe(false)
    expect(p.up(2)).toBe(false)
  })

  it('two fingers on one spot do not start a pinch', () => {
    const p = new PinchTracker()
    p.down(1, 5, 5, 1)
    p.down(2, 5, 5, 1)
    expect(p.pinching).toBe(false)
    expect(p.move(2, 50, 50)).toBeNull()
  })
})

describe('double tap', () => {
  it('two quick taps near each other make one double tap', () => {
    const d = new DoubleTap()
    d.down(1, 10, 10, 0)
    expect(d.up(1, 11, 10, 80)).toBe(false)
    d.down(1, 14, 12, 250)
    expect(d.up(1, 14, 12, 320)).toBe(true)
    // A third tap starts afresh.
    d.down(1, 14, 12, 400)
    expect(d.up(1, 14, 12, 450)).toBe(false)
  })

  it('a single tap, a slow second tap or a far one is not a double tap', () => {
    const d = new DoubleTap()
    d.down(1, 10, 10, 0); d.up(1, 10, 10, 50)
    d.down(1, 10, 10, 500)
    expect(d.up(1, 10, 10, 550)).toBe(false) // too slow (but it counts as a first tap)
    d.down(1, 100, 100, 600)
    expect(d.up(1, 100, 100, 650)).toBe(false) // too far
  })

  it('a long press is no tap, and the window runs from the first tap\'s start', () => {
    const d = new DoubleTap()
    d.down(1, 10, 10, 0)
    expect(d.up(1, 10, 10, 600)).toBe(false) // a long press
    d.down(1, 10, 10, 650)
    expect(d.up(1, 10, 10, 700)).toBe(false) // long press + tap is not a double tap
    // A slow first tap (200 ms) and a second starting 320 ms after the first began: too late.
    const e = new DoubleTap()
    e.down(1, 10, 10, 0); e.up(1, 10, 10, 200)
    e.down(1, 10, 10, 320)
    expect(e.up(1, 10, 10, 360)).toBe(false)
  })

  it('a scroll, a drag, a cancel or a second finger is not a tap', () => {
    const d = new DoubleTap()
    d.down(1, 10, 10, 0); d.up(1, 10, 10, 50)
    d.down(1, 10, 10, 100)
    expect(d.up(1, 10, 60, 150)).toBe(false) // dragged
    d.down(1, 10, 10, 200); d.up(1, 10, 10, 250)
    d.down(1, 10, 10, 300)
    expect(d.up(1, 10, 10, 350, true)).toBe(false) // the view scrolled
    d.down(1, 10, 10, 400); d.up(1, 10, 10, 450)
    d.down(1, 10, 10, 500); d.cancel(1)
    d.down(1, 10, 10, 550)
    expect(d.up(1, 10, 10, 600)).toBe(false)
    d.down(1, 10, 10, 700); d.up(1, 10, 10, 720)
    d.down(1, 10, 10, 800)
    expect(d.down(2, 60, 10, 810)).toBe(false) // a pinch
    expect(d.up(1, 10, 10, 850)).toBe(false)
  })
})
