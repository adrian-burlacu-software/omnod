import { readFileSync } from 'node:fs'
import { parseColorsToml, themeTokens, tokensToCss } from './theme'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const themeDir = () => process.env.OMNOD_THEME_DIR || join(homedir(), '.config', 'omarchy', 'current', 'theme')

/** The live theme as CSS; tokyo-night when there is no readable Omarchy theme. */
export function currentThemeCss(): string {
  let roles: Record<string, string> = {}
  try {
    roles = parseColorsToml(readFileSync(join(themeDir(), 'colors.toml'), 'utf8'))
  } catch { /* no Omarchy theme: fallback */ }
  return tokensToCss(themeTokens(roles))
}
