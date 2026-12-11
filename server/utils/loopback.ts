// INV-8: Omnod only ever talks to the phone itself.
import { isIP } from 'node:net'

/** True for 127.0.0.0/8, ::1 and IPv4-mapped ::ffff:127.x.x.x. Anything else, including empty, is false. */
export function isLoopback(addr?: string | null): boolean {
  if (!addr) return false
  let a = addr.trim().toLowerCase()
  if (a.startsWith('[') && a.endsWith(']')) a = a.slice(1, -1)
  const zone = a.indexOf('%')
  if (zone !== -1) a = a.slice(0, zone)
  if (a.startsWith('::ffff:')) {
    const v4 = a.slice(7)
    if (isIP(v4) === 4) a = v4
  }
  const kind = isIP(a)
  if (kind === 4) return a.split('.')[0] === '127'
  if (kind === 6) {
    // ::1 in any spelling (0:0:0:0:0:0:0:1, ::0:1, ...)
    const parts = a.split('::')
    if (parts.length > 2) return false
    const head = parts[0] ? parts[0].split(':') : []
    const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : []
    const fill = parts.length === 2 ? 8 - head.length - tail.length : 0
    const groups = [...head, ...Array(Math.max(0, fill)).fill('0'), ...tail]
    if (groups.length !== 8) return false
    return groups.slice(0, 7).every(g => /^0+$/.test(g)) && /^0*1$/.test(groups[7])
  }
  return false
}

/** True when a Host header names this machine (blocks DNS-rebinding pages). */
export function isLoopbackHost(host?: string | null): boolean {
  if (!host) return false
  let h = host.trim().toLowerCase()
  if (h.startsWith('[')) h = h.slice(1, h.indexOf(']'))
  else if (h.includes(':') && h.split(':').length === 2) h = h.split(':')[0] ?? ''
  return h === 'localhost' || h.endsWith('.localhost') || isLoopback(h)
}

/** A browser Origin is acceptable when absent (non-browser client) or a loopback http(s) origin. */
export function isLoopbackOrigin(origin?: string | null): boolean {
  if (!origin) return true
  try {
    const u = new URL(origin)
    return (u.protocol === 'http:' || u.protocol === 'https:') && isLoopbackHost(u.host)
  } catch {
    return false
  }
}
