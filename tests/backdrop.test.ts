import { expect, test } from 'vitest'
import { backdropLayout } from '../src/backdrop.ts'

const screen = { w: 2000, h: 1000 }
const square = { w: 500, h: 500 }

test('fill covers the screen and crops the overflow evenly', () => {
  expect(backdropLayout('fill', 100, square, screen)).toEqual({ x: 0, y: -500, w: 2000, h: 2000, repeat: false })
})

test('fit shows the whole picture, centred', () => {
  expect(backdropLayout('fit', 100, square, screen)).toEqual({ x: 500, y: 0, w: 1000, h: 1000, repeat: false })
})

test('actual size uses one picture pixel per screen pixel and repeats to cover the desk', () => {
  expect(backdropLayout('actual', 250, square, screen)).toEqual({ x: 750, y: 250, w: 500, h: 500, repeat: true })
})

test('a percentage scales from the actual size, in proportion', () => {
  expect(backdropLayout('percent', 50, { w: 800, h: 400 }, screen)).toEqual({ x: 800, y: 400, w: 400, h: 200, repeat: true })
})

test('a picture that already covers the screen does not repeat', () => {
  expect(backdropLayout('percent', 400, square, screen)).toEqual({ x: 0, y: -500, w: 2000, h: 2000, repeat: false })
})
