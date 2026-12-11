// Omarchy theme -> Omnod tokens, with a WCAG 2.2 AA contrast lift that keeps the hue.
export type RGB = [number, number, number]

/** Minimal parser for colors.toml: `key = "#hex"` lines only; everything else is ignored. */
export function parseColorsToml(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const m = line.match(/^([A-Za-z0-9_-]+)\s*=\s*["']\s*(#[0-9a-fA-F]{3,8})\s*["']\s*(?:#.*)?$/)
    if (!m || !m[1] || !m[2]) continue
    const hex = normHex(m[2])
    if (hex) out[m[1]] = hex
  }
  return out
}

export function normHex(h: string): string | null {
  let s = h.trim().replace(/^#/, '').toLowerCase()
  if (!/^[0-9a-f]+$/.test(s)) return null
  if (s.length === 3 || s.length === 4) s = s.slice(0, 3).split('').map(c => c + c).join('')
  else if (s.length === 8) s = s.slice(0, 6)
  else if (s.length !== 6) return null
  return '#' + s
}

export function hexToRgb(h: string): RGB {
  const s = (normHex(h) || '#000000').slice(1)
  return [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16)) as RGB
}

export function rgbToHex([r, g, b]: RGB): string {
  return '#' + [r, g, b].map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = hexToRgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

export function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, s, l]
}

export function hslToRgb([h, s, l]: [number, number, number]): RGB {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const f = (t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255]
}

const minContrast = (fg: string, surfaces: string[]) => Math.min(...surfaces.map(s => contrast(fg, s)))

/**
 * Moves `fg`'s lightness away from the surfaces until it reaches `ratio` against every one of them,
 * keeping hue and saturation. Returns `fg` unchanged when it already passes.
 */
export function liftContrast(fg: string, surfaces: string[], ratio: number): string {
  const start = normHex(fg) || '#000000'
  if (minContrast(start, surfaces) >= ratio) return start
  const [h, s, l0] = rgbToHsl(hexToRgb(start))
  const avgLum = surfaces.reduce((a, x) => a + luminance(x), 0) / surfaces.length
  const dirs = avgLum < 0.18 ? [1, -1] : [-1, 1]
  let best = start
  let bestScore = minContrast(start, surfaces)
  for (const dir of dirs) {
    for (let l = l0; l >= 0 && l <= 1; l += dir * 0.005) {
      const c = rgbToHex(hslToRgb([h, s, Math.min(1, Math.max(0, l))]))
      const score = minContrast(c, surfaces)
      if (score >= ratio) return c
      if (score > bestScore) { best = c; bestScore = score }
    }
  }
  return best
}

/** DESIGN.md tokens and the Omarchy role each one takes. The values are tokyo-night, the fallback. */
export const TOKENS = {
  'surface-base': ['background', '#1a1b26'],
  'surface-sunken': ['dark_background', '#13141c'],
  'surface-raised': ['lighter_background', '#24283b'],
  'ink-primary': ['foreground', '#a9b1d6'],
  'ink-strong': ['bright_foreground', '#c0caf5'],
  'ink-secondary': ['dark_foreground', '#565f89'],
  'border-frame': ['muted', '#414868'],
  'accent': ['accent', '#7aa2f7'],
  'status-add': ['green', '#9ece6a'],
  'status-remove': ['red', '#f7768e'],
  'status-waiting': ['yellow', '#e0af68'],
} as const

export type TokenName = keyof typeof TOKENS
export type Tokens = Record<TokenName | 'on-waiting', string> & { scheme: 'dark' | 'light' }

const mix = (a: string, b: string, t: number) => {
  const A = hexToRgb(a), B = hexToRgb(b)
  return rgbToHex([0, 1, 2].map(i => A[i]! + (B[i]! - A[i]!) * t) as RGB)
}

/** Maps theme roles to tokens, fills gaps sensibly, then lifts every colour to WCAG 2.2 AA. */
export function themeTokens(roles: Record<string, string>): Tokens {
  const bg = roles.background || TOKENS['surface-base'][1]
  const fg = roles.foreground || TOKENS['ink-primary'][1]
  const dark = luminance(bg) < 0.3
  // Roles a theme may leave out are derived from its own background and foreground.
  const derived: Record<string, string> = {
    dark_background: dark ? mix(bg, '#000000', 0.25) : mix(bg, '#000000', 0.06),
    lighter_background: dark ? mix(bg, '#ffffff', 0.07) : mix(bg, '#000000', 0.05),
    bright_foreground: fg,
    dark_foreground: mix(fg, bg, 0.45),
    muted: mix(fg, bg, 0.65),
  }
  const themed = Object.keys(roles).length > 0
  const t = {} as Record<TokenName, string>
  for (const [name, [role, fallback]] of Object.entries(TOKENS) as [TokenName, readonly [string, string]][])
    t[name] = roles[role] || (themed ? derived[role] : undefined) || fallback
  const surfaces = [t['surface-base'], t['surface-raised'], t['surface-sunken']]
  for (const name of ['ink-primary', 'ink-strong', 'ink-secondary', 'accent', 'status-add', 'status-remove', 'status-waiting'] as const)
    t[name] = liftContrast(t[name], surfaces, 4.5)
  t['border-frame'] = liftContrast(t['border-frame'], [t['surface-base'], t['surface-raised']], 3)
  // Text on the yellow connection bar.
  const onWaiting = [t['surface-sunken'], '#000000', '#ffffff'].find(c => contrast(c, t['status-waiting']) >= 4.5) || '#000000'
  return { ...t, 'on-waiting': onWaiting, scheme: dark ? 'dark' : 'light' }
}

export function tokensToCss(t: Tokens): string {
  const vars = (Object.keys(TOKENS) as TokenName[]).map(k => `  --${k}: ${t[k]};`).join('\n')
  return `:root {\n  color-scheme: ${t.scheme};\n${vars}\n  --on-waiting: ${t['on-waiting']};\n}\n`
}
