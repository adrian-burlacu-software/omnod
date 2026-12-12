// A double tap, told apart from single taps, scrolls and pinches: pure, so it is unit-tested.
// A tap is one finger down and up within ~250 ms, without moving more than a few px and without the
// view scrolling (a long press is no tap); two taps make a double tap when the second starts within
// ~300 ms of the first one's start and lands near it.
export const TAP_SLOP = 10
export const TAP_MAX_MS = 250
export const DOUBLE_TAP_MS = 300
export const DOUBLE_TAP_GAP = 24

export class DoubleTap {
  private press: { id: number, x: number, y: number, t: number } | null = null
  private last: { x: number, y: number, t: number } | null = null
  private fingers = new Set<number>()

  /** A finger down; true when it may be a tap (the only finger). A second finger spoils both. */
  down(id: number, x: number, y: number, t: number): boolean {
    this.fingers.add(id)
    if (this.fingers.size > 1) {
      this.press = null
      this.last = null
      return false
    }
    this.press = { id, x, y, t }
    return true
  }

  /** A finger up: true when it completes a double tap. `scrolled`: the view moved meanwhile. */
  up(id: number, x: number, y: number, t: number, scrolled = false): boolean {
    this.fingers.delete(id)
    const p = this.press
    if (!p || p.id !== id) return false
    this.press = null
    if (scrolled || t - p.t > TAP_MAX_MS || Math.hypot(x - p.x, y - p.y) > TAP_SLOP) {
      this.last = null
      return false
    }
    const l = this.last
    if (l && p.t - l.t <= DOUBLE_TAP_MS && Math.hypot(p.x - l.x, p.y - l.y) <= DOUBLE_TAP_GAP) {
      this.last = null
      return true
    }
    this.last = { x: p.x, y: p.y, t: p.t }
    return false
  }

  /** The browser took the finger (a scroll began): no tap. */
  cancel(id: number) {
    this.fingers.delete(id)
    if (this.press?.id === id) this.press = null
    this.last = null
  }
}
