import { contains, samplePoints, visibleFraction } from './geometry.ts'
import type { Placed, Placement, Rng, Size } from './geometry.ts'

const CANDIDATES = 24
const MIN_VISIBLE = 0.75

/** Picks a random spot, favouring the parts of the desk with the fewest photos on them. */
export function choosePlacement(desk: Size, print: Size, placed: Placed[], maxTilt: number, rng: Rng): Placement {
  const tilt = () => (rng() * 2 - 1) * maxTilt
  let best: Placement | null = null
  let bestScore = Infinity
  for (let i = 0; i < CANDIDATES; i++) {
    const at = { cx: rng() * desk.w, cy: rng() * desk.h, angle: tilt() }
    if (visibleFraction(at, print, desk) < MIN_VISIBLE) continue
    const score = crowding(at, print, placed)
    if (score < bestScore) {
      best = at
      bestScore = score
    }
  }
  return best ?? { cx: desk.w / 2, cy: desk.h / 2, angle: tilt() }
}

/** Average number of photos already lying under this spot. */
function crowding(at: Placement, print: Size, placed: Placed[]): number {
  const points = samplePoints(at, print, 5)
  const reach = Math.hypot(print.w, print.h) / 2
  let covers = 0
  for (const other of placed) {
    const gap = Math.hypot(other.at.cx - at.cx, other.at.cy - at.cy)
    if (gap > reach + Math.hypot(other.print.w, other.print.h) / 2) continue
    for (const p of points) if (contains(p, other.at, other.print)) covers++
  }
  return covers / points.length
}
