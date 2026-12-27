import { printLayout } from './geometry.ts'
import type { Point, Rng, Size } from './geometry.ts'
import { returnPose, TOSS_MS, tossPose, VIEW_MS, viewPose } from './motion.ts'
import type { Pose } from './motion.ts'
import { rescaled } from './pile.ts'
import type { Pile, PileItem, PrintStyle } from './pile.ts'
import { choosePlacement } from './placement.ts'

export type NextPhoto = { photoId: string; natural: Size }
type Loose = Omit<PileItem, 'id'>
/** A photo in the air. `from` is set when it is being returned after viewing. */
export type Flight = { item: Loose; from: Pose | null; seed: number; elapsed: number }
/** The open photo. `caught` is set when it was picked out of the air, and `drag` is how far a finger has pulled it. */
export type Viewed = { item: Loose; elapsed: number; caught: { scale: number; lift: number } | null; drag: number }
export type Phase = 'tossing' | 'viewing'

export type PlayerDeps = {
  next(): Promise<NextPhoto | null>
  /** The photo after (1) or before (-1) this one in the chosen order. */
  beside(photoId: string, step: 1 | -1): Promise<NextPhoto | null>
  pile: Pile
  desk(): Size
  style(): PrintStyle
  maxTilt(): number
  intervalMs(): number
  reducedMotion?(): boolean
  /** Told which photo is open, or null once it goes back. */
  onView?(photoId: string | null): void
  rng: Rng
}

const MAX_FRAME_MS = 100
/** A second click sooner than this is half of a double click, not a separate request. */
const DOUBLE_CLICK_MS = 350
/** How quickly a photo that was dragged but not swiped settles back. */
const SETTLE_MS = 60

/** Decides what happens when: tossing, pausing, opening a photo and putting it back. */
export class Player {
  readonly #deps: PlayerDeps
  #flights: Flight[] = []
  #viewed: Viewed | null = null
  #dragging = false
  /** Set while the photo to open next is loading. A new object each time, so late arrivals are ignored. */
  #turning: object | null = null
  #paused = false
  #sinceToss = Infinity
  #sincePutBack = Infinity
  #ready: NextPhoto | null = null
  #skipWanted = false
  /** Changes on reset, so photos requested before it are ignored. */
  #session = 0
  #loadingFor = -1

  constructor(deps: PlayerDeps) {
    this.#deps = deps
  }

  get phase(): Phase {
    return this.#viewed || this.#turning ? 'viewing' : 'tossing'
  }
  get paused(): boolean {
    return this.#paused
  }
  get flights(): readonly Flight[] {
    return this.#flights
  }
  get viewed(): Viewed | null {
    return this.#viewed
  }

  /** The photo fetched in advance for the next toss. */
  get waiting(): string | null {
    return this.#ready?.photoId ?? null
  }

  tick(dtMs: number): void {
    // Browsers stop frames in hidden tabs, so the next frame can report hours at once.
    const dt = Math.min(dtMs, MAX_FRAME_MS)
    this.#advanceFlights(dt)
    this.#sincePutBack += dt
    if (this.#viewed) {
      this.#viewed.elapsed += dt
      if (!this.#dragging) this.#viewed.drag *= Math.exp(-dt / SETTLE_MS)
      return
    }
    if (this.#turning) return
    if (!this.#paused) this.#sinceToss += dt
    const due = !this.#paused && this.#sinceToss >= this.#deps.intervalMs()
    if (!due && !this.#skipWanted) return
    if (this.#ready) this.#toss(this.#ready)
    else this.#load()
  }

  click(p: Point): void {
    if (this.#viewed) {
      if (this.#viewed.elapsed < DOUBLE_CLICK_MS) return
      this.#putBack()
      this.#sincePutBack = 0
      return
    }
    if (this.#sincePutBack < DOUBLE_CLICK_MS) return
    if (this.#turning) {
      this.#turning = null
      return
    }
    const hit = this.#deps.pile.hit(p)
    if (!hit) return
    const { id, ...item } = hit
    this.#deps.pile.lift(id)
    this.#open(item)
  }

  /** Moves the open photo sideways with a finger. */
  drag(dx: number): void {
    if (!this.#viewed) return
    this.#dragging = true
    this.#viewed.drag = dx
  }

  /** Lets go of a dragged photo, which settles back in the middle. */
  release(): void {
    this.#dragging = false
  }

  /** Tosses the open photo back and opens the one after (1) or before (-1) it. */
  turn(step: 1 | -1): void {
    if (!this.#viewed) return
    const { photoId } = this.#viewed.item
    this.#putBack()
    this.#sincePutBack = 0
    const turning = (this.#turning = {})
    const settle = (photo: NextPhoto | null) => {
      if (this.#turning !== turning) return
      this.#turning = null
      if (photo) this.#pickUp(photo, step)
    }
    this.#deps.beside(photoId, step).then(settle, () => settle(null))
  }

  /** Returns the open photo to the desk. False if none was open. */
  escape(): boolean {
    if (this.#turning) {
      this.#turning = null
      return true
    }
    if (!this.#viewed) return false
    this.#putBack()
    return true
  }

  togglePause(): void {
    this.#paused = !this.#paused
  }

  skip(): void {
    if (!this.escape()) this.#skipWanted = true
  }

  /** Clears the desk and starts afresh. */
  reset(): void {
    this.#deps.pile.clear()
    this.#flights = []
    this.#viewed = null
    this.#turning = null
    this.#deps.onView?.(null)
    this.#sinceToss = Infinity
    this.#skipWanted = false
    this.discardNext()
  }

  /** Drops the photo fetched in advance, for when the order changes. */
  discardNext(): void {
    this.#ready = null
    this.#session++
  }

  resized(from: Size, to: Size): void {
    this.#deps.pile.rescale(from, to)
    for (const flight of this.#flights) flight.item = rescaled(flight.item, from, to)
    if (this.#viewed) this.#viewed.item = rescaled(this.#viewed.item, from, to)
  }

  poseOf(flight: Flight): Pose {
    const t = flight.elapsed / TOSS_MS
    const { at, print } = flight.item
    if (flight.from) return returnPose(flight.from, at, t)
    return tossPose(at, print, this.#deps.desk(), flight.seed, t, this.#deps.reducedMotion?.() ?? false)
  }

  viewedPose(): Pose | null {
    if (!this.#viewed) return null
    const { item, elapsed, caught, drag } = this.#viewed
    const pose = viewPose({ ...item.at, ...caught }, item.print, this.#deps.desk(), elapsed / VIEW_MS)
    return { ...pose, cx: pose.cx + drag }
  }

  #advanceFlights(dt: number): void {
    for (const flight of this.#flights) flight.elapsed += dt
    for (const flight of this.#flights) if (flight.elapsed >= TOSS_MS) this.#deps.pile.land(flight.item)
    this.#flights = this.#flights.filter((flight) => flight.elapsed < TOSS_MS)
  }

  #toss(photo: NextPhoto): void {
    const print = this.#printOf(photo)
    this.#launch({ ...print, at: this.#spotFor(print.print) }, null)
    this.#ready = null
    this.#skipWanted = false
    // Fetch the next one now, so a slow connection does not delay the next toss.
    this.#load()
  }

  #printOf({ photoId, natural }: NextPhoto): Omit<Loose, 'at'> {
    const style = this.#deps.style()
    const desk = this.#deps.desk()
    const { print } = printLayout(natural, style.size * Math.min(desk.w, desk.h), style.border)
    return { photoId, style, print }
  }

  #open(item: Loose, caught: Viewed['caught'] = null): void {
    this.#dragging = false
    this.#viewed = { item, elapsed: 0, caught, drag: 0 }
    this.#deps.onView?.(item.photoId)
  }

  /** Opens a photo from wherever it is: in the air, on the desk, or else from the side being swiped from. */
  #pickUp(photo: NextPhoto, step: 1 | -1): void {
    const { photoId } = photo
    // It has now been seen, so do not toss it as the next photo too.
    if (this.#ready?.photoId === photoId) this.#ready = null
    const flight = this.#flights.findLast((f) => f.item.photoId === photoId)
    if (flight) {
      const { cx, cy, angle, scale, lift } = this.poseOf(flight)
      this.#flights = this.#flights.filter((f) => f !== flight)
      return this.#open({ ...flight.item, at: { cx, cy, angle } }, { scale, lift })
    }
    const landed = this.#deps.pile.items.findLast((item) => item.photoId === photoId)
    if (landed) {
      const { id, ...item } = landed
      this.#deps.pile.lift(id)
      return this.#open(item)
    }
    const print = this.#printOf(photo)
    const { w, h } = this.#deps.desk()
    const outside = Math.hypot(print.print.w, print.print.h) / 2
    this.#open({ ...print, at: { cx: step > 0 ? w + outside : -outside, cy: h / 2, angle: step * 0.2 } })
  }

  #putBack(): void {
    const from = this.viewedPose()
    const { item } = this.#viewed!
    this.#viewed = null
    this.#deps.onView?.(null)
    this.#launch({ ...item, at: this.#spotFor(item.print) }, from)
  }

  #launch(item: Loose, from: Pose | null): void {
    this.#flights.push({ item, from, seed: Math.floor(this.#deps.rng() * 2 ** 31), elapsed: 0 })
    this.#sinceToss = 0
  }

  #spotFor(print: Size) {
    const { pile, desk, maxTilt, rng } = this.#deps
    return choosePlacement(desk(), print, [...pile.items, ...this.#flights.map((f) => f.item)], maxTilt(), rng)
  }

  #load(): void {
    const session = this.#session
    if (this.#loadingFor === session) return
    this.#loadingFor = session
    const settle = (photo: NextPhoto | null) => {
      if (this.#loadingFor === session) this.#loadingFor = -1
      if (session !== this.#session) return
      if (photo) this.#ready = photo
      // Nothing to show, so wait a full interval before asking again.
      else {
        this.#sinceToss = 0
        this.#skipWanted = false
      }
    }
    this.#deps.next().then(settle, () => settle(null))
  }
}
