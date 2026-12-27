import { backdropLayout } from './backdrop.ts'
import type { BackgroundFit } from './backdrop.ts'
import type { Backdrop } from './backgrounds.ts'
import { printLayout } from './geometry.ts'
import type { Placed, Placement, Size } from './geometry.ts'
import type { Pose } from './motion.ts'
import type { Pile, PileItem } from './pile.ts'
import type { Player } from './player.ts'
import type { Prints } from './prints.ts'

const DESK_COLOUR = '#5b3a21'
const MAX_PIXEL_RATIO = 2
const PRINT_MEMORY = 256 * 1024 * 1024
const MERGE_LIMITS = { min: 40, max: 1500 }

type Item = Omit<PileItem, 'id'>
type Layer = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }

/**
 * Draws the desk in three layers, so most frames only move one photo:
 * `base` is the background with merged photos, `desk` adds the pile, and the screen adds photos in the air.
 */
export class Stage {
  readonly #screen: Layer
  readonly #base = layer(document.createElement('canvas'))
  readonly #desk = layer(document.createElement('canvas'))
  readonly #player: Player
  readonly #pile: Pile
  readonly #prints: Prints
  #background: Backdrop | null = null
  #fitting: { fit: BackgroundFit; percent: number } = { fit: 'fill', percent: 100 }
  #size: Size = { w: 0, h: 0 }
  #ratio = 1
  #drawn = new Map<number, PileItem>()
  #drawnVersion = -1
  #screenIsClean = false
  #lastFrame = 0
  /** A sharp copy of the open photo. It is separate so large pictures never stay on the pile. */
  #closeUp: { photoId: string; side: number; bitmap: ImageBitmap | null } | null = null

  constructor(canvas: HTMLCanvasElement, player: Player, pile: Pile, prints: Prints) {
    this.#screen = layer(canvas)
    this.#player = player
    this.#pile = pile
    this.#prints = prints
    prints.onChange = () => this.#redrawAll()
    this.#fit()
  }

  get size(): Size {
    return this.#size
  }

  /** The picture size, in real pixels, needed for a print this many CSS pixels long. */
  pixels(length: number): number {
    return Math.ceil(length * this.#ratio)
  }

  setBackground(background: Backdrop | null): void {
    if (this.#background !== background) this.#background?.bitmap.close()
    this.#background = background
    this.#redrawAll()
  }

  setBackgroundFit(fit: BackgroundFit, percent: number): void {
    if (fit === this.#fitting.fit && percent === this.#fitting.percent) return
    this.#fitting = { fit, percent }
    this.#redrawAll()
  }

  start(): void {
    const frame = (now: number) => {
      this.#fit()
      this.#player.tick(now - (this.#lastFrame || now))
      this.#lastFrame = now
      this.#draw()
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }

  /** Matches the canvases to the window. */
  #fit(): void {
    const { clientWidth: w, clientHeight: h } = this.#screen.canvas
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
    // A minimised window reports no size. Keep the old one rather than squash the pile to nothing.
    if (w === 0 || h === 0) return
    if (w === this.#size.w && h === this.#size.h && ratio === this.#ratio) return
    const before = this.#size
    this.#size = { w, h }
    this.#ratio = ratio
    for (const { canvas } of [this.#screen, this.#base, this.#desk]) {
      canvas.width = Math.round(w * ratio)
      canvas.height = Math.round(h * ratio)
    }
    if (before.w > 0) this.#player.resized(before, this.#size)
    this.#redrawAll()
  }

  #redrawAll(): void {
    this.#paintBackground()
    this.#drawn.clear()
    this.#drawnVersion = -1
    copy(this.#base, this.#desk)
    this.#screenIsClean = false
  }

  #paintBackground(): void {
    const { ctx, canvas } = this.#base
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = DESK_COLOUR
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    if (!this.#background) return
    const { bitmap, natural } = this.#background
    const { fit, percent } = this.#fitting
    const { x, y, w, h, repeat } = backdropLayout(fit, percent, natural, { w: canvas.width, h: canvas.height })
    ctx.imageSmoothingQuality = 'high'
    if (!repeat) return ctx.drawImage(bitmap, x, y, w, h)
    const pattern = ctx.createPattern(bitmap, 'repeat')!
    pattern.setTransform(new DOMMatrix([w / bitmap.width, 0, 0, h / bitmap.height, x, y]))
    ctx.fillStyle = pattern
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }

  #draw(): void {
    if (this.#pile.version !== this.#drawnVersion) this.#updatePile()
    const viewed = this.#player.viewed
    if (!viewed) this.#dropCloseUp()
    const moving = this.#player.flights.length > 0 || viewed !== null
    if (!moving && this.#screenIsClean) return
    copy(this.#desk, this.#screen)
    for (const flight of this.#player.flights) this.#paint(this.#screen.ctx, flight.item, this.#player.poseOf(flight))
    if (viewed) {
      const pose = this.#player.viewedPose()!
      this.#paint(this.#screen.ctx, viewed.item, pose, this.#closeUpFor(viewed.item))
    }
    this.#screenIsClean = !moving
  }

  /** Brings the pile layer up to date, redrawing only what changed. */
  #updatePile(): void {
    const current = new Map(this.#pile.items.map((item) => [item.id, item]))
    const removed = [...this.#drawn.values()].filter((item) => !current.has(item.id))
    for (const item of removed) this.#repairWhere(item)
    for (const item of this.#pile.items) {
      if (this.#drawn.has(item.id)) continue
      this.#paint(this.#desk.ctx, item, resting(item.at))
      this.#prints.sharpen(item.photoId, this.pixels(Math.max(item.print.w, item.print.h)))
    }
    for (const item of this.#pile.takeMergeable(this.#size, this.#mergeLimit())) {
      this.#paint(this.#base.ctx, item, resting(item.at))
      current.delete(item.id)
    }
    this.#drawn = current
    this.#drawnVersion = this.#pile.version
    this.#screenIsClean = false
    this.#prints.prune(this.#photosInUse())
  }

  /** Repaints the patch of desk a lifted photo has uncovered. */
  #repairWhere(gone: PileItem): void {
    const { ctx, canvas } = this.#desk
    const reach = this.#reach(gone)
    const { cx, cy } = gone.at
    ctx.save()
    ctx.setTransform(this.#ratio, 0, 0, this.#ratio, 0, 0)
    ctx.beginPath()
    ctx.rect(cx - reach, cy - reach, reach * 2, reach * 2)
    ctx.clip()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(this.#base.canvas, 0, 0, canvas.width, canvas.height)
    for (const item of this.#pile.items) {
      if (!this.#drawn.has(item.id)) continue
      const other = this.#reach(item)
      if (Math.abs(item.at.cx - cx) > reach + other || Math.abs(item.at.cy - cy) > reach + other) continue
      this.#paint(ctx, item, resting(item.at))
    }
    ctx.restore()
  }

  /** How far a print and its shadow stretch from its centre. */
  #reach(item: Item): number {
    const shadow = this.#shadow(item, 0)
    return Math.hypot(item.print.w, item.print.h) / 2 + shadow.blur + shadow.offset + 2
  }

  #shadow(item: Item, lift: number): { blur: number; offset: number; alpha: number } {
    const unit = item.style.shadow * Math.min(this.#size.w, this.#size.h)
    return {
      blur: unit * (0.0175 + 0.045 * lift),
      offset: unit * (0.007 + 0.04 * lift),
      alpha: 0.6 - 0.25 * lift,
    }
  }

  #paint(ctx: CanvasRenderingContext2D, item: Item, pose: Pose, sharper: ImageBitmap | null = null): void {
    const bitmap = sharper ?? this.#prints.get(item.photoId)
    const { print, style } = item
    const k = this.#ratio * pose.scale
    const cos = Math.cos(pose.angle) * k
    const sin = Math.sin(pose.angle) * k
    ctx.save()
    ctx.setTransform(cos, sin, -sin, cos, pose.cx * this.#ratio, pose.cy * this.#ratio)
    ctx.globalAlpha = pose.alpha
    ctx.imageSmoothingQuality = 'high'
    if (style.shadow > 0) {
      // Canvas shadows ignore rotation, so the light always comes from the top left.
      const { blur, offset, alpha } = this.#shadow(item, pose.lift)
      ctx.shadowColor = `rgba(0, 0, 0, ${alpha})`
      ctx.shadowBlur = blur * this.#ratio
      ctx.shadowOffsetX = ctx.shadowOffsetY = offset * this.#ratio
    }
    ctx.fillStyle = style.border.style === 'none' ? '#ddd' : style.border.color
    ctx.fillRect(-print.w / 2, -print.h / 2, print.w, print.h)
    ctx.shadowColor = 'transparent'
    if (bitmap) {
      const natural = { w: bitmap.width, h: bitmap.height }
      const { image } = printLayout(natural, Math.max(print.w, print.h), style.border)
      ctx.drawImage(bitmap, image.x - print.w / 2, image.y - print.h / 2, image.w, image.h)
    }
    ctx.restore()
  }

  #closeUpFor(item: Item): ImageBitmap | null {
    const { print, photoId } = item
    const scale = Math.min(this.#size.w / print.w, this.#size.h / print.h)
    const side = this.pixels(Math.max(print.w, print.h) * scale)
    if (this.#closeUp?.photoId === photoId && this.#closeUp.side >= side) return this.#closeUp.bitmap
    const previous = this.#closeUp?.photoId === photoId ? this.#closeUp.bitmap : null
    const wanted = { photoId, side, bitmap: previous }
    this.#closeUp = wanted
    this.#prints
      .photo(photoId)
      ?.load(side)
      .then(
        (bitmap) => {
          if (this.#closeUp !== wanted) return bitmap.close()
          wanted.bitmap?.close()
          wanted.bitmap = bitmap
        },
        () => {}, // The copy from the pile stays on show.
      )
    return previous
  }

  #dropCloseUp(): void {
    this.#closeUp?.bitmap?.close()
    this.#closeUp = null
  }

  #photosInUse(): Set<string> {
    const items: Item[] = [...this.#pile.items, ...this.#player.flights.map((f) => f.item)]
    if (this.#player.viewed) items.push(this.#player.viewed.item)
    const ids = new Set(items.map((item) => item.photoId))
    if (this.#player.waiting) ids.add(this.#player.waiting)
    return ids
  }

  #mergeLimit(): number {
    const newest: Placed | undefined = this.#pile.items.at(-1)
    if (!newest) return MERGE_LIMITS.max
    const bytes = newest.print.w * newest.print.h * this.#ratio ** 2 * 4
    return Math.max(MERGE_LIMITS.min, Math.min(MERGE_LIMITS.max, Math.floor(PRINT_MEMORY / bytes)))
  }
}

function resting(at: Placement): Pose {
  return { ...at, scale: 1, lift: 0, alpha: 1 }
}

function layer(canvas: HTMLCanvasElement): Layer {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('This browser cannot draw the desk')
  return { canvas, ctx }
}

function copy(from: Layer, to: Layer): void {
  to.ctx.setTransform(1, 0, 0, 1, 0, 0)
  to.ctx.drawImage(from.canvas, 0, 0)
}
