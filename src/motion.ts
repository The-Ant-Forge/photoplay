import type { Placement, Size } from './geometry.ts'
import { seeded } from './random.ts'

/** Lift runs from 0 (lying on the desk) to 1 (held in the air), and drives the shadow. */
export type Pose = Placement & { scale: number; lift: number; alpha: number }

export const TOSS_MS = 400
export const VIEW_MS = 290
const AIR_SCALE = 0.22
const VIEW_FILL = 0.94

const easeOut = (t: number) => 1 - (1 - t) ** 3
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const rest = (to: Placement): Pose => ({ ...to, scale: 1, lift: 0, alpha: 1 })

/** A photo flying in from a random side of the desk. The seed fixes the side and the spin. */
export function tossPose(to: Placement, print: Size, desk: Size, seed: number, t: number, reduced: boolean): Pose {
  if (reduced) return { ...rest(to), alpha: t }
  if (t >= 1) return rest(to)
  const from = entry(to, print, desk, seed)
  const travelled = easeOut(t)
  const lift = 1 - t ** 2
  return {
    cx: mix(from.cx, to.cx, travelled),
    cy: mix(from.cy, to.cy, travelled),
    angle: mix(from.angle, to.angle, travelled),
    scale: 1 + AIR_SCALE * lift,
    lift,
    alpha: 1,
  }
}

function entry(to: Placement, print: Size, desk: Size, seed: number): Placement {
  const rng = seeded(seed)
  const outside = (Math.hypot(print.w, print.h) / 2) * (1 + AIR_SCALE)
  const side = Math.floor(rng() * 4)
  const drift = (rng() - 0.5) * 0.8
  const spin = (0.4 + rng() * 0.8) * (rng() < 0.5 ? -1 : 1)
  const across = side < 2
  return {
    cx: across ? (side === 0 ? -outside : desk.w + outside) : to.cx + drift * desk.w,
    cy: across ? to.cy + drift * desk.h : side === 2 ? -outside : desk.h + outside,
    angle: to.angle + spin,
  }
}

/** A photo picked up from the desk and held up to the viewer. */
export function viewPose(from: Placement & { scale?: number; lift?: number }, print: Size, desk: Size, t: number): Pose {
  const k = easeInOut(Math.min(t, 1))
  const full = VIEW_FILL * Math.min(desk.w / print.w, desk.h / print.h)
  return {
    cx: mix(from.cx, desk.w / 2, k),
    cy: mix(from.cy, desk.h / 2, k),
    angle: mix(from.angle, 0, k),
    scale: mix(from.scale ?? 1, full, k),
    lift: mix(from.lift ?? 0, 1, k),
    alpha: 1,
  }
}

/** A viewed photo thrown back down. */
export function returnPose(from: Pose, to: Placement, t: number): Pose {
  if (t >= 1) return rest(to)
  const k = easeOut(t)
  return {
    cx: mix(from.cx, to.cx, k),
    cy: mix(from.cy, to.cy, k),
    angle: mix(from.angle, to.angle, k),
    scale: mix(from.scale, 1, k),
    lift: from.lift * (1 - t ** 2),
    alpha: 1,
  }
}
