// The chat follows its end while pinned there: content growing never stops that, only the reader
// scrolling up does.
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import ChatStream from '~/components/ChatStream.vue'

const observers: (() => void)[] = []
vi.stubGlobal('ResizeObserver', class {
  constructor(private cb: () => void) { observers.push(cb) }
  observe() {}
  disconnect() {}
})
const resized = () => { for (const cb of observers) cb() }

describe('ChatStream following the end', () => {
  it('stays at the end when a burst lands with a scroll event before the resize; scrolling up stops it', async () => {
    const w = mount(ChatStream, {
      props: { items: [], cards: [], ended: false, empty: '', epoch: 0, connected: true },
      attachTo: document.body,
      global: { stubs: { ChatItem: true, PermissionCard: true, QuestionCard: true } },
    })
    const el = w.get('main').element as HTMLElement
    // A scroller with real limits: 500 px tall, its scroll position clamped to the content.
    let height = 1000
    let top = 0
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 500 })
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => height })
    Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => { top = Math.max(0, Math.min(v, height - 500)) } })
    const scroll = () => el.dispatchEvent(new Event('scroll'))

    resized()
    expect(top).toBe(500)
    // A burst of change cards: 300 px more, and a scroll event before the resize callback.
    height = 1300
    scroll()
    resized()
    expect(top).toBe(800)

    // The reader scrolls up: the chat no longer follows.
    top = 600
    scroll()
    height = 1600
    resized()
    expect(top).toBe(600)

    // Back at the end, it follows again.
    top = 1100
    scroll()
    height = 1900
    resized()
    expect(top).toBe(1400)
    w.unmount()
  })
})
