// Omnod's pixel agent creature. '#' is a filled pixel. Shared by the header icon and scripts/make-icons.mjs.
export const SPRITE = [
  '..######..',
  '.########.',
  '##..##..##',
  '##..##..##',
  '##########',
  '##########',
  '.########.',
  '.#.#..#.#.',
  '#..#..#..#',
]

/** Filled pixels as [x, y] pairs. */
export function spritePixels(rows = SPRITE) {
  const out = []
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') out.push([x, y]) }))
  return out
}
