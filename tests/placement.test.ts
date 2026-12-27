import { expect, test } from 'vitest'
import { visibleFraction, type Placed } from '../src/geometry.ts'
import { choosePlacement } from '../src/placement.ts'
import { seeded } from '../src/random.ts'

const desk = { w: 1920, h: 1080 }
const print = { w: 162, h: 108 }

test('small photos spread over the whole desk', () => {
  const placed: Placed[] = []
  const rng = seeded(1)
  for (let i = 0; i < 40; i++) placed.push({ print, at: choosePlacement(desk, print, placed, 0.2, rng) })
  const cells = new Set(placed.map((p) => `${Math.floor(p.at.cx / 640)},${Math.floor(p.at.cy / 360)}`))
  expect(cells.size).toBe(9)
  for (const p of placed) {
    expect(visibleFraction(p.at, print, desk)).toBeGreaterThanOrEqual(0.75)
    expect(Math.abs(p.at.angle)).toBeLessThanOrEqual(0.2)
  }
})

test('a print nearly as large as the desk still gets a place', () => {
  const big = { w: 312, h: 208 }
  const phone = { w: 390, h: 844 }
  const at = choosePlacement(phone, big, [], 0.78, seeded(2))
  expect(visibleFraction(at, big, phone)).toBeGreaterThanOrEqual(0.75)
})
