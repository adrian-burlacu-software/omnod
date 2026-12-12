// The code view's switches (Settings, "Code"): wrap on and line numbers off by default, kept on the phone.
import { describe, expect, it } from 'vitest'
import { CODE_VIEW_KEY, loadCodeView, saveCodeView } from '../app/composables/useCodeView'

function memory(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, m }
}

describe('code view options', () => {
  it('wrap on, numbers off when nothing is stored, or the stored value is broken', () => {
    expect(loadCodeView(memory())).toEqual({ wrap: true, numbers: false })
    expect(loadCodeView(memory({ [CODE_VIEW_KEY]: '{oops' }))).toEqual({ wrap: true, numbers: false })
    expect(loadCodeView(memory({ [CODE_VIEW_KEY]: '"x"' }))).toEqual({ wrap: true, numbers: false })
    expect(loadCodeView(null)).toEqual({ wrap: true, numbers: false })
  })

  it('remembers each switch', () => {
    const s = memory()
    saveCodeView(s, { wrap: false, numbers: true })
    expect(JSON.parse(s.m.get(CODE_VIEW_KEY)!)).toEqual({ wrap: false, numbers: true })
    expect(loadCodeView(s)).toEqual({ wrap: false, numbers: true })
    saveCodeView(s, { wrap: true, numbers: false })
    expect(loadCodeView(s)).toEqual({ wrap: true, numbers: false })
  })

  it('storage that throws gives the defaults and no error', () => {
    const throwing = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    expect(loadCodeView(throwing)).toEqual({ wrap: true, numbers: false })
    expect(() => saveCodeView(throwing, { wrap: false, numbers: false })).not.toThrow()
  })
})
