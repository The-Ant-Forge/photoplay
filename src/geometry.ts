export type Size = { w: number; h: number }
export type Point = { x: number; y: number }
export type Rect = Point & Size
/** Where a print's centre lies on the desk, in CSS pixels, and its rotation in radians. */
export type Placement = { cx: number; cy: number; angle: number }
/** Width is a fraction of the photo's longer side. */
export type Border = { style: 'none' | 'even' | 'polaroid'; color: string; width: number }
export type Placed = { at: Placement; print: Size }
/** Returns a number from 0 up to, but not including, 1. */
export type Rng = () => number

const POLAROID_BOTTOM = 3

/** Sizes a print so its longer side, border included, equals `longest`. */
export function printLayout(photo: Size, longest: number, border: Border): { print: Size; image: Rect } {
  const edge = border.style === 'none' ? 0 : border.width * Math.max(photo.w, photo.h)
  const bottom = border.style === 'polaroid' ? edge * POLAROID_BOTTOM : edge
  const w = photo.w + edge * 2
  const h = photo.h + edge + bottom
  const scale = longest / Math.max(w, h)
  return {
    print: { w: w * scale, h: h * scale },
    image: { x: edge * scale, y: edge * scale, w: photo.w * scale, h: photo.h * scale },
  }
}

export function contains(p: Point, at: Placement, print: Size): boolean {
  const dx = p.x - at.cx
  const dy = p.y - at.cy
  const cos = Math.cos(at.angle)
  const sin = Math.sin(at.angle)
  return Math.abs(dx * cos + dy * sin) <= print.w / 2 && Math.abs(dy * cos - dx * sin) <= print.h / 2
}

/** An n by n grid of points spread evenly over a print, in desk coordinates. */
export function samplePoints(at: Placement, print: Size, n: number): Point[] {
  const cos = Math.cos(at.angle)
  const sin = Math.sin(at.angle)
  const points: Point[] = []
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const x = ((col + 0.5) / n - 0.5) * print.w
      const y = ((row + 0.5) / n - 0.5) * print.h
      points.push({ x: at.cx + x * cos - y * sin, y: at.cy + x * sin + y * cos })
    }
  }
  return points
}

export function onDesk(p: Point, desk: Size): boolean {
  return p.x >= 0 && p.y >= 0 && p.x <= desk.w && p.y <= desk.h
}

/** How much of a print is within the desk, from 0 to 1. */
export function visibleFraction(at: Placement, print: Size, desk: Size): number {
  const points = samplePoints(at, print, 20)
  return points.filter((p) => onDesk(p, desk)).length / points.length
}
