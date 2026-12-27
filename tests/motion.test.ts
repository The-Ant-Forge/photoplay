import { expect, test } from 'vitest'
import { visibleFraction } from '../src/geometry.ts'
import { returnPose, tossPose, viewPose } from '../src/motion.ts'

const desk = { w: 1280, h: 720 }
const print = { w: 252, h: 168 }
const to = { cx: 400, cy: 300, angle: 0.1 }
const steps = Array.from({ length: 21 }, (_, i) => i / 20)

test('a toss starts off the desk and ends exactly in place', () => {
  for (let seed = 1; seed <= 20; seed++) {
    expect(visibleFraction(tossPose(to, print, desk, seed, 0, false), print, desk)).toBe(0)
    expect(tossPose(to, print, desk, seed, 1, false)).toEqual({ ...to, scale: 1, lift: 0, alpha: 1 })
  }
})

test('tosses come from every side', () => {
  const sides = new Set<string>()
  for (let seed = 1; seed <= 40; seed++) {
    const { cx, cy } = tossPose(to, print, desk, seed, 0, false)
    sides.add(cx < 0 ? 'left' : cx > desk.w ? 'right' : cy < 0 ? 'top' : 'bottom')
  }
  expect(sides.size).toBe(4)
})

test('a photo only shrinks as it falls', () => {
  const scales = steps.map((t) => tossPose(to, print, desk, 3, t, false).scale)
  for (let i = 1; i < scales.length; i++) expect(scales[i]).toBeLessThanOrEqual(scales[i - 1])
  expect(scales[0]).toBeGreaterThan(1)
})

test('with reduced motion a photo fades in without moving', () => {
  for (const t of steps) {
    expect(tossPose(to, print, desk, 3, t, true)).toEqual({ ...to, scale: 1, lift: 0, alpha: t })
  }
})

test.each([
  ['landscape', { w: 252, h: 168 }],
  ['portrait', { w: 168, h: 252 }],
])('a viewed %s photo is straight, centred and as large as fits', (_, size) => {
  const pose = viewPose(to, size, desk, 1)
  expect(pose).toMatchObject({ cx: 640, cy: 360, angle: 0 })
  const fill = Math.max((size.w * pose.scale) / desk.w, (size.h * pose.scale) / desk.h)
  expect(fill).toBeCloseTo(0.94)
})

test('viewing starts from where the photo lay', () => {
  expect(viewPose(to, print, desk, 0)).toMatchObject({ ...to, scale: 1, lift: 0 })
})

test('returning goes from the viewed pose to the new spot', () => {
  const from = viewPose(to, print, desk, 1)
  const target = { cx: 900, cy: 500, angle: -0.2 }
  expect(returnPose(from, target, 0)).toMatchObject({ cx: from.cx, cy: from.cy, scale: from.scale })
  expect(returnPose(from, target, 1)).toEqual({ ...target, scale: 1, lift: 0, alpha: 1 })
})
