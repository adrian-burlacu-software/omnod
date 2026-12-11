import { readFileSync, existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, liftContrast, luminance, parseColorsToml, rgbToHsl, hexToRgb, themeTokens, tokensToCss, TOKENS } from '../server/utils/theme'

const TOKYO = `
mode = "dark"
accent = "#7aa2f7"
muted = "#414868"   # a comment
background = "#1a1b26"
dark_background = "#13141c"
lighter_background = "#24283b"
foreground = "#a9b1d6"
dark_foreground = "#565f89"
bright_foreground = "#c0caf5"
red = "#f7768e"
yellow = "#e0af68"
green = "#9ece6a"
[section]
bogus = 12
short = '#abc'
`

describe('parseColorsToml', () => {
  it('reads key = "#hex" lines and ignores everything else', () => {
    const r = parseColorsToml(TOKYO)
    expect(r.background).toBe('#1a1b26')
    expect(r.muted).toBe('#414868')
    expect(r.short).toBe('#aabbcc')
    expect(r.mode).toBeUndefined()
    expect(r.bogus).toBeUndefined()
  })
  it('survives garbage', () => {
    expect(parseColorsToml('= = =\n"x"\nkey = "#zzzzzz"')).toEqual({})
  })
})

describe('contrast', () => {
  it('matches WCAG reference values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
    expect(luminance('#ffffff')).toBeCloseTo(1, 5)
  })
  it('tokyo-night dark_foreground fails AA on background', () => {
    expect(contrast('#565f89', '#1a1b26')).toBeLessThan(4.5)
  })
})

describe('liftContrast', () => {
  it('lifts until it passes, keeping the hue', () => {
    const lifted = liftContrast('#565f89', ['#1a1b26', '#24283b'], 4.5)
    expect(contrast(lifted, '#1a1b26')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(lifted, '#24283b')).toBeGreaterThanOrEqual(4.5)
    const [h0] = rgbToHsl(hexToRgb('#565f89'))
    const [h1] = rgbToHsl(hexToRgb(lifted))
    expect(Math.abs(h0 - h1)).toBeLessThan(0.02)
  })
  it('leaves passing colours alone', () => {
    expect(liftContrast('#c0caf5', ['#1a1b26'], 4.5)).toBe('#c0caf5')
  })
  it('darkens on light surfaces', () => {
    const c = liftContrast('#aaaaaa', ['#ffffff'], 4.5)
    expect(luminance(c)).toBeLessThan(luminance('#aaaaaa'))
    expect(contrast(c, '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })
})

describe('themeTokens', () => {
  it('maps tokyo-night roles and lifts ink-secondary above 4.5:1', () => {
    const t = themeTokens(parseColorsToml(TOKYO))
    expect(t['surface-base']).toBe('#1a1b26')
    expect(t.accent).toBe('#7aa2f7')
    expect(t['ink-secondary']).not.toBe('#565f89')
    for (const k of ['ink-primary', 'ink-strong', 'ink-secondary', 'accent', 'status-add', 'status-remove', 'status-waiting'] as const) {
      for (const s of ['surface-base', 'surface-raised', 'surface-sunken'] as const)
        expect(contrast(t[k], t[s]), `${k} on ${s}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(t['border-frame'], t['surface-base'])).toBeGreaterThanOrEqual(3)
    expect(contrast(t['on-waiting'], t['status-waiting'])).toBeGreaterThanOrEqual(4.5)
  })
  it('falls back to tokyo-night without a theme', () => {
    const t = themeTokens({})
    expect(t['surface-base']).toBe(TOKENS['surface-base'][1])
    expect(t.scheme).toBe('dark')
  })
  it('handles a light theme missing roles', () => {
    const t = themeTokens({ background: '#fafafa', foreground: '#999999', accent: '#88aaff' })
    expect(t.scheme).toBe('light')
    expect(contrast(t['ink-primary'], t['surface-base'])).toBeGreaterThanOrEqual(4.5)
    expect(contrast(t.accent, t['surface-raised'])).toBeGreaterThanOrEqual(4.5)
  })
  it('emits CSS variables', () => {
    const css = tokensToCss(themeTokens(parseColorsToml(TOKYO)))
    expect(css).toMatch(/--ink-secondary: #[0-9a-f]{6};/)
    expect(css).toMatch(/color-scheme: dark/)
  })
  it.runIf(existsSync(`${process.env.HOME}/.config/omarchy/current/theme/colors.toml`))('passes AA on the live theme', () => {
    const t = themeTokens(parseColorsToml(readFileSync(`${process.env.HOME}/.config/omarchy/current/theme/colors.toml`, 'utf8')))
    expect(contrast(t['ink-secondary'], t['surface-base'])).toBeGreaterThanOrEqual(4.5)
  })
})
