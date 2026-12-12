// Pinch to zoom one kind of text (chat, code or lists) on the element `target`: the page itself never
// zooms (touch-action in omnod.css). The reader keeps their place: the entry under the pinch centre
// (the nearest `anchor` match) stays where it is on screen, by moving the scroller. The size is saved
// once the pinch ends. One finger still scrolls.
import { onBeforeUnmount, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { PinchTracker } from '~/utils/pinch'
import { useTextScale } from '~/composables/useTextScale'
import type { ScaleKind } from '~/utils/textScale'

export interface PinchOptions {
  /** Selector for the entry kept in place under the pinch centre. */
  anchor: string
  /** The element that scrolls (default: the target). */
  scroller?: () => HTMLElement | null
  /** False to skip keeping the place (the chat pinned to its end follows the end instead). */
  keepPlace?: () => boolean
  /** After each size change (CodeMirror re-measures its lines). */
  changed?: () => void
}

export function usePinch(target: MaybeRefOrGetter<HTMLElement | null>, kind: ScaleKind, opts: PinchOptions) {
  const zoom = useTextScale(kind)
  const tracker = new PinchTracker()

  function onDown(e: PointerEvent) {
    if (e.pointerType !== 'touch') return
    tracker.down(e.pointerId, e.clientX, e.clientY, zoom.state.scale)
  }
  function onMove(e: PointerEvent) {
    const next = tracker.move(e.pointerId, e.clientX, e.clientY)
    if (next === null || next === zoom.state.scale) return
    const c = tracker.centre()
    const sc = opts.scroller?.() ?? toValue(target)
    const anchor = c && sc && (opts.keepPlace?.() ?? true)
      ? (document.elementFromPoint(c.x, c.y)?.closest(opts.anchor) as HTMLElement | null)
      : null
    const before = anchor && sc?.contains(anchor) ? anchor.getBoundingClientRect().top : undefined
    zoom.set(next, false)
    if (anchor && sc && before !== undefined) sc.scrollTop += anchor.getBoundingClientRect().top - before
    opts.changed?.()
  }
  function onUp(e: PointerEvent) {
    if (tracker.up(e.pointerId)) zoom.set(zoom.state.scale) // saved once the pinch ends
  }

  const events = [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp]] as const
  const bind = (el: HTMLElement | null, on: boolean) => {
    if (!el) return
    for (const [name, fn] of events) {
      if (on) el.addEventListener(name, fn as EventListener, { capture: true, passive: true })
      else el.removeEventListener(name, fn as EventListener, { capture: true })
    }
  }
  let bound: HTMLElement | null = null
  watch(() => toValue(target), (el) => { bind(bound, false); bound = el; bind(el, true) }, { immediate: true, flush: 'post' })
  onBeforeUnmount(() => { bind(bound, false); bound = null })
  /** True while two fingers pinch (a scroll then is the pinch's own place-keeping, not the reader's). */
  return { ...zoom, pinching: () => tracker.pinching }
}
