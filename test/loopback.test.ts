import { describe, expect, it } from 'vitest'
import { isLoopback, isLoopbackHost, isLoopbackOrigin } from '../server/utils/loopback'

describe('isLoopback', () => {
  it.each(['127.0.0.1', '127.5.6.7', '::1', '0:0:0:0:0:0:0:1', '::ffff:127.0.0.1', '[::1]', '::FFFF:127.1.2.3'])('accepts %s', (a) => {
    expect(isLoopback(a)).toBe(true)
  })
  it.each(['192.168.1.5', '10.0.0.1', '::ffff:192.168.1.5', '::2', 'fe80::1', '128.0.0.1', '0.0.0.0', '', undefined, null, 'localhost', 'not an ip', '1::1'])('refuses %s', (a) => {
    expect(isLoopback(a as string)).toBe(false)
  })
})

describe('isLoopbackHost / isLoopbackOrigin', () => {
  it('accepts loopback hosts', () => {
    for (const h of ['localhost:4917', '127.0.0.1:4917', '[::1]:4917', 'localhost', '127.0.0.1']) expect(isLoopbackHost(h)).toBe(true)
  })
  it('refuses other hosts (DNS rebinding)', () => {
    for (const h of ['evil.example:4917', '192.168.1.2:4917', '', undefined]) expect(isLoopbackHost(h as string)).toBe(false)
  })
  it('allows no origin and loopback origins only', () => {
    expect(isLoopbackOrigin(undefined)).toBe(true)
    expect(isLoopbackOrigin('http://localhost:4917')).toBe(true)
    expect(isLoopbackOrigin('http://127.0.0.1:4917')).toBe(true)
    expect(isLoopbackOrigin('https://evil.example')).toBe(false)
    expect(isLoopbackOrigin('null')).toBe(false)
  })
})
