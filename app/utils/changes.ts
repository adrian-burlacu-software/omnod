// Words for a changed file: what a screen reader hears, so colour is never the only signal.
import type { ChangedFile } from '~/composables/useOmnod'

export const baseName = (p: string) => p.split('/').pop() || p
export const dirName = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')

/** "4 added, 1 removed, changing", "new, binary or too large", "no changes". */
export function changeWords(f: ChangedFile | null | undefined): string {
  if (!f) return 'no changes'
  const parts: string[] = []
  if (f.status === 'added') parts.push('new')
  if (f.status === 'deleted') parts.push('deleted')
  if (f.binary) parts.push('binary or too large')
  else parts.push(`${f.add} added, ${f.del} removed`)
  if (f.changing) parts.push('changing')
  return parts.join(', ')
}

/** E02-REQ-07: the change after `current` among `count`, wrapping to the first; -1 with none. */
export const nextChange = (current: number, count: number) => (count > 0 ? (current + 1) % count : -1)
