import { describe, expect, it } from 'vitest'
import { relTime } from '../app/utils/relTime'

describe('relTime', () => {
  it('reads as a short relative time', () => {
    const now = Date.UTC(2026, 11, 11, 12)
    expect(relTime(now - 10_000, now)).toBe('just now')
    expect(relTime(now - 5 * 60_000, now)).toBe('5 min ago')
    expect(relTime(now - 2 * 3600_000, now)).toBe('2 h ago')
    expect(relTime(now - 3 * 86400_000, now)).toBe('3 d ago')
    expect(relTime(Date.UTC(2026, 0, 2), now)).toBe('2026-01-02')
    expect(relTime(now + 5000, now)).toBe('just now')
  })
})
