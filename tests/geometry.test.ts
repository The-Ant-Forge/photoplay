import { expect, test } from 'vitest'
import { contains, printLayout, visibleFraction, type Border } from '../src/geometry.ts'

const white = (style: Border['style']): Border => ({ style, color: '#fff', width: 0.04 })

test('the longest side includes the border', () => {
  const { print } = printLayout({ w: 1500, h: 1000 }, 378, white('even'))
  expect(print.w).toBeCloseTo(378)
  expect(print.h).toBeCloseTo((378 * 1120) / 1620)
})

test('polaroid has a bottom edge three times the others', () => {
  const { print, image } = printLayout({ w: 1000, h: 1500 }, 1740, white('polaroid'))
  expect(print).toEqual({ w: 1120, h: 1740 })
  expect(image).toEqual({ x: 60, y: 60, w: 1000, h: 1500 })
})

test('no border fills the print', () => {
  expect(printLayout({ w: 200, h: 100 }, 100, white('none')).image).toEqual({ x: 0, y: 0, w: 100, h: 50 })
})

test('hit testing respects rotation', () => {
  const at = { cx: 100, cy: 100, angle: Math.PI / 2 }
  expect(contains({ x: 100, y: 145 }, at, { w: 100, h: 20 })).toBe(true)
  expect(contains({ x: 145, y: 100 }, at, { w: 100, h: 20 })).toBe(false)
})

test('a print centred on the desk edge is half visible', () => {
  const seen = visibleFraction({ cx: 0, cy: 500, angle: 0 }, { w: 100, h: 100 }, { w: 1000, h: 1000 })
  expect(seen).toBeCloseTo(0.5, 1)
})
