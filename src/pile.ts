import { contains, onDesk, samplePoints } from './geometry.ts'
import type { Border, Placed, Point, Size } from './geometry.ts'

/** Size is a fraction of the desk's shorter side; shadow runs from 0 (none) to 1 (very large). */
export type PrintStyle = { size: number; border: Border; shadow: number }
export type PileItem = Placed & { id: number; photoId: string; style: PrintStyle }

const DEFAULT_LIMIT = 1500

/**
 * The photos lying on the desk, oldest first. It holds no pictures, so a deep pile costs little.
 * Once over its limit, buried photos are handed back to be painted permanently into the background.
 */
export class Pile {
  #items: PileItem[] = []
  #nextId = 1
  #version = 0
  #maxItems: number

  constructor(limits: { maxItems: number } = { maxItems: DEFAULT_LIMIT }) {
    this.#maxItems = limits.maxItems
  }

  /** Goes up whenever the pile changes, so drawing can skip unchanged frames. */
  get version(): number {
    return this.#version
  }

  get items(): readonly PileItem[] {
    return this.#items
  }

  land(item: Omit<PileItem, 'id'>): PileItem {
    const landed = { ...item, id: this.#nextId++ }
    this.#items.push(landed)
    this.#version++
    return landed
  }

  hit(p: Point): PileItem | null {
    return this.#items.findLast((item) => contains(p, item.at, item.print)) ?? null
  }

  lift(id: number): PileItem | null {
    const index = this.#items.findIndex((item) => item.id === id)
    if (index < 0) return null
    this.#version++
    return this.#items.splice(index, 1)[0]
  }

  isBuried(item: PileItem, desk: Size): boolean {
    const newer = this.#items.slice(this.#items.indexOf(item) + 1).filter((other) => near(item, other))
    return samplePoints(item.at, item.print, 12).every(
      (p) => !onDesk(p, desk) || newer.some((other) => contains(p, other.at, other.print)),
    )
  }

  /** Removes and returns the photos to paint into the background, in painting order. */
  takeMergeable(desk: Size, limit = this.#maxItems): PileItem[] {
    const taken: PileItem[] = []
    while (this.#items.length > limit) {
      let index = this.#items.findIndex((item, i) => this.#nothingOlderUnder(i) && this.isBuried(item, desk))
      if (index < 0 && this.#items.length > limit * 2) {
        // Out of room. A buried photo will be under the wrong neighbour, but nobody can see that.
        index = Math.max(0, this.#items.findIndex((item) => this.isBuried(item, desk)))
      }
      if (index < 0) break
      taken.push(...this.#items.splice(index, 1))
      this.#version++
    }
    return taken
  }

  rescale(from: Size, to: Size): void {
    this.#items = this.#items.map((item) => rescaled(item, from, to))
    this.#version++
  }

  clear(): void {
    this.#items = []
    this.#version++
  }

  /** Painting a photo into the background puts it under everything left in the pile. */
  #nothingOlderUnder(index: number): boolean {
    return !this.#items.slice(0, index).some((older) => near(this.#items[index], older))
  }
}

/** The same print, moved and resized to suit a desk that has changed size. */
export function rescaled<T extends Placed>(item: T, from: Size, to: Size): T {
  const scale = Math.min(to.w, to.h) / Math.min(from.w, from.h)
  return {
    ...item,
    at: { cx: (item.at.cx * to.w) / from.w, cy: (item.at.cy * to.h) / from.h, angle: item.at.angle },
    print: { w: item.print.w * scale, h: item.print.h * scale },
  }
}

/** True if two prints might touch. It compares enclosing circles, so it errs towards true. */
function near(a: Placed, b: Placed): boolean {
  const reach = (Math.hypot(a.print.w, a.print.h) + Math.hypot(b.print.w, b.print.h)) / 2
  return Math.hypot(a.at.cx - b.at.cx, a.at.cy - b.at.cy) < reach
}
