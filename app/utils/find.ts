// Find on the phone (story 3.2). The Files sheet's name box (E03-REQ-04): file names filtered as the
// user types, from the project's file list, by the file's own name only. And the marks on a name or
// a text search's line, by the Pattern and Match case toggles.
import { treeOrder } from '../../shared/order'

export const MAX_NAME_HITS = 50

/** A search's two toggles (story 3.2): `.*` Pattern and `Aa` Match case. */
export interface TextOptions { regex: boolean, matchCase: boolean }

/** The expression for `q` by the toggles (the text escaped when Pattern is off), or null when it is not one. */
export function textRegExp(q: string, o: TextOptions, global = false): RegExp | null {
  try {
    return new RegExp(o.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), (o.matchCase ? '' : 'i') + (global ? 'g' : ''))
  } catch {
    return null
  }
}

/**
 * The files whose own name (never a folder above it) matches `q` (E03-REQ-04): Pattern off, the
 * name holds the text; Pattern on, a JavaScript regular expression finds a match in it. Match case
 * off: any case. Names starting with the match first, then shorter names, then tree order; at most
 * `max` (`more`: others matched too). Empty or space-only text matches nothing; an expression that
 * is not one is `invalid`.
 */
export function matchFiles(files: readonly string[], q: string, o: TextOptions = { regex: false, matchCase: false }, max = MAX_NAME_HITS): { files: string[], more: boolean } | { invalid: true } {
  const text = o.regex ? q : q.trim()
  if (!text.trim()) return { files: [], more: false }
  const re = textRegExp(text, o)
  if (!re) return { invalid: true }
  const hits: { path: string, start: boolean, len: number }[] = []
  for (const path of files) {
    const name = path.slice(path.lastIndexOf('/') + 1)
    const m = re.exec(name)
    if (!m) continue
    hits.push({ path, start: m.index === 0, len: name.length })
  }
  hits.sort((a, b) => Number(b.start) - Number(a.start) || a.len - b.len || treeOrder(a.path, b.path))
  return { files: hits.slice(0, max).map(h => h.path), more: hits.length > max }
}

/**
 * A line split around each match of `q`, for marking them. With Pattern on the expression is
 * tried as a JavaScript one (git's are POSIX: close enough to mark); one it cannot read marks nothing.
 */
export function markParts(text: string, q: string, o: TextOptions = { regex: false, matchCase: false }): { text: string, hit: boolean }[] {
  if (!q) return [{ text, hit: false }]
  const re = textRegExp(q, o, true)
  if (!re) return [{ text, hit: false }]
  const out: { text: string, hit: boolean }[] = []
  let pos = 0
  for (const m of text.matchAll(re)) {
    if (!m[0]) continue
    const at = m.index!
    if (at > pos) out.push({ text: text.slice(pos, at), hit: false })
    out.push({ text: m[0], hit: true })
    pos = at + m[0].length
  }
  if (pos < text.length || !out.length) out.push({ text: text.slice(pos), hit: false })
  return out
}

/** One file's lines in a text search's results, in the order git listed them. */
export interface HitGroup<H extends { path: string }> { path: string, hits: H[] }

/** Text results grouped by file (story 3.2): one group per file, its lines under it. */
export function groupHits<H extends { path: string }>(hits: readonly H[]): HitGroup<H>[] {
  const by = new Map<string, HitGroup<H>>()
  for (const h of hits) {
    let g = by.get(h.path)
    if (!g) { g = { path: h.path, hits: [] }; by.set(h.path, g) }
    g.hits.push(h)
  }
  return [...by.values()]
}
