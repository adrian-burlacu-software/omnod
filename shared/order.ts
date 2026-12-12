// Project-tree order, shared by the server (the Changes list, the Files sheet) and the phone (the
// find box's ties). Pure: no Node and no browser APIs.

/**
 * Project-tree order, as a file explorer shows it: segment by segment, folders before files at
 * each level, then by name (case-insensitive). The user asked for it (2026-12-11).
 */
export function treeOrder(a: string, b: string): number {
  const x = a.split('/'), y = b.split('/')
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const xDir = i < x.length - 1, yDir = i < y.length - 1
    if (x[i] === y[i]) continue
    if (xDir !== yDir) return xDir ? -1 : 1
    return nameOrder(x[i]!, y[i]!)
  }
  return x.length - y.length
}

/** Two names in one folder, as treeOrder compares them: case-insensitive and numeric, then exact. */
export function nameOrder(a: string, b: string): number {
  const c = a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })
  return c || (a < b ? -1 : a > b ? 1 : 0)
}
