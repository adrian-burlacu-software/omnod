// The two-finger pinch behind every zoomable screen (usePinch): pure, so it is unit-tested. Two
// touches down start a pinch from the current scale; moving them scales by how far they spread;
// lifting either ends it. One finger is left alone (it scrolls).
import { clampScale } from './textScale'

export interface Point { x: number, y: number }

export class PinchTracker {
  private touches = new Map<number, Point>()
  private start: { dist: number, scale: number } | null = null

  get pinching() { return this.start !== null }

  private pair(): [Point, Point] | null {
    const [a, b] = [...this.touches.values()]
    return a && b ? [a, b] : null
  }

  private spread() {
    const p = this.pair()
    return p ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0
  }

  /** The point between the two fingers, or null with fewer than two. */
  centre(): Point | null {
    const p = this.pair()
    return p ? { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 } : null
  }

  /** A finger down; the second starts a pinch from `scale`. */
  down(id: number, x: number, y: number, scale: number) {
    this.touches.set(id, { x, y })
    if (this.touches.size === 2) {
      const d = this.spread()
      this.start = d > 0 ? { dist: d, scale } : null
    }
  }

  /** A finger moved: the scale the pinch now asks for (clamped), or null when not pinching. */
  move(id: number, x: number, y: number): number | null {
    if (!this.touches.has(id)) return null
    this.touches.set(id, { x, y })
    if (!this.start || this.touches.size !== 2) return null
    return clampScale(this.start.scale * (this.spread() / this.start.dist))
  }

  /** A finger up or cancelled: true when that ended a pinch (time to keep the size). */
  up(id: number): boolean {
    if (!this.touches.delete(id)) return false
    if (this.start && this.touches.size < 2) {
      this.start = null
      return true
    }
    return false
  }
}
