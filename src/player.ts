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
export type Viewed = { item: Loose; elapsed: number }
export type Phase = 'tossing' | 'viewing'

export type PlayerDeps = {
  next(): Promise<NextPhoto | null>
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

/** Decides what happens when: tossing, pausing, opening a photo and putting it back. */
export class Player {
  readonly #deps: PlayerDeps
  #flights: Flight[] = []
  #viewed: Viewed | null = null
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
    return this.#viewed ? 'viewing' : 'tossing'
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
      return
    }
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
    const hit = this.#deps.pile.hit(p)
    if (!hit) return
    const { id, ...item } = hit
    this.#deps.pile.lift(id)
    this.#viewed = { item, elapsed: 0 }
    this.#deps.onView?.(item.photoId)
  }

  /** Returns the open photo to the desk. False if none was open. */
  escape(): boolean {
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
    const { item, elapsed } = this.#viewed
    return viewPose(item.at, item.print, this.#deps.desk(), elapsed / VIEW_MS)
  }

  #advanceFlights(dt: number): void {
    for (const flight of this.#flights) flight.elapsed += dt
    for (const flight of this.#flights) if (flight.elapsed >= TOSS_MS) this.#deps.pile.land(flight.item)
    this.#flights = this.#flights.filter((flight) => flight.elapsed < TOSS_MS)
  }

  #toss(photo: NextPhoto): void {
    const style = this.#deps.style()
    const desk = this.#deps.desk()
    const { print } = printLayout(photo.natural, style.size * Math.min(desk.w, desk.h), style.border)
    this.#launch({ photoId: photo.photoId, style, print, at: this.#spotFor(print) }, null)
    this.#ready = null
    this.#skipWanted = false
    // Fetch the next one now, so a slow connection does not delay the next toss.
    this.#load()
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
