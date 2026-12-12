// A then-diff's double-tapped line, found in today's file (2026-12-12).
import { describe, expect, it } from 'vitest'
import { mapLine } from '../app/utils/editor'

describe('mapLine', () => {
  const then = 'a\nb\nc\nd\ne\n'
  it('unchanged text keeps the line', () => {
    expect(mapLine(then, then, 3)).toBe(3)
  })
  it('lines added or removed above move it', () => {
    expect(mapLine(then, 'x\ny\na\nb\nc\nd\ne\n', 3)).toBe(5)
    expect(mapLine(then, 'b\nc\nd\ne\n', 3)).toBe(2)
  })
  it('edits below leave it alone', () => {
    expect(mapLine(then, 'a\nb\nc\nD\nE\nF\n', 2)).toBe(2)
  })
  it('a line that is gone lands on the nearest surviving line', () => {
    const n = mapLine(then, 'a\nb\nd\ne\n', 3)
    expect([2, 3]).toContain(n)
    // Everything after it gone: the end of the file.
    expect(mapLine(then, 'a\n', 4)).toBeLessThanOrEqual(2)
  })
  it('a line past the end of a shorter file stays in range', () => {
    expect(mapLine('a\nb\n', '', 2)).toBe(1)
  })
})
