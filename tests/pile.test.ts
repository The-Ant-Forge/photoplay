import { expect, test } from 'vitest'
import { Pile, type PrintStyle } from '../src/pile.ts'

const desk = { w: 1000, h: 500 }
const style: PrintStyle = { size: 0.2, border: { style: 'even', color: '#fff', width: 0.04 }, shadow: 0.4 }
const print = { w: 100, h: 60 }
const put = (pile: Pile, cx: number, cy: number, photoId = 'p') =>
  pile.land({ at: { cx, cy, angle: 0 }, print, photoId, style })
const ids = (items: readonly { id: number }[]) => items.map((i) => i.id)

test('hit finds the topmost photo, or nothing on bare desk', () => {
  const pile = new Pile()
  put(pile, 200, 200)
  const top = put(pile, 220, 200)
  expect(pile.hit({ x: 210, y: 200 })?.id).toBe(top.id)
  expect(pile.hit({ x: 800, y: 400 })).toBeNull()
})

test('lifting a photo uncovers the one beneath', () => {
  const pile = new Pile()
  const under = put(pile, 200, 200)
  const top = put(pile, 200, 200)
  expect(pile.lift(top.id)?.id).toBe(top.id)
  expect(pile.hit({ x: 200, y: 200 })?.id).toBe(under.id)
  expect(ids(pile.items)).toEqual([under.id])
  expect(pile.lift(top.id)).toBeNull()
})

test('a photo is buried only when nothing of it shows', () => {
  const pile = new Pile()
  const a = put(pile, 200, 200)
  put(pile, 250, 200)
  expect(pile.isBuried(a, desk)).toBe(false)
  put(pile, 200, 200)
  expect(pile.isBuried(a, desk)).toBe(true)
})

test('the part hanging off the desk does not count as showing', () => {
  const pile = new Pile()
  const a = put(pile, 0, 200)
  pile.land({ at: { cx: 30, cy: 200, angle: 0 }, print: { w: 60, h: 80 }, photoId: 'q', style })
  expect(pile.isBuried(a, desk)).toBe(true)
})

test('nothing merges until the pile is over its limit', () => {
  const pile = new Pile({ maxItems: 3 })
  for (let i = 0; i < 3; i++) put(pile, 200, 200)
  expect(pile.takeMergeable(desk)).toEqual([])
})

test('the oldest buried photos merge first', () => {
  const pile = new Pile({ maxItems: 3 })
  const all = Array.from({ length: 5 }, () => put(pile, 200, 200))
  expect(ids(pile.takeMergeable(desk))).toEqual([all[0].id, all[1].id])
  expect(pile.items).toHaveLength(3)
})

test('a visible photo stays liftable however old it is', () => {
  const pile = new Pile({ maxItems: 3 })
  const visible = put(pile, 800, 400)
  const stack = Array.from({ length: 4 }, () => put(pile, 200, 200))
  expect(ids(pile.takeMergeable(desk))).toEqual([stack[0].id, stack[1].id])
  expect(pile.hit({ x: 800, y: 400 })?.id).toBe(visible.id)
})

test('a buried photo lying on an older visible one does not merge beneath it', () => {
  const pile = new Pile({ maxItems: 3 })
  put(pile, 200, 200)
  for (let i = 0; i < 3; i++) put(pile, 260, 200)
  expect(pile.takeMergeable(desk)).toEqual([])
  expect(pile.items).toHaveLength(4)
})

test('at twice the limit the oldest merges regardless', () => {
  const pile = new Pile({ maxItems: 3 })
  const all = Array.from({ length: 7 }, (_, i) => put(pile, 60 + i * 130, 200))
  expect(ids(pile.takeMergeable(desk))).toEqual([all[0].id])
  expect(pile.items).toHaveLength(6)
})

test('rescale keeps photos in proportion to the desk', () => {
  const pile = new Pile()
  pile.land({ at: { cx: 500, cy: 250, angle: 0.1 }, print, photoId: 'p', style })
  pile.rescale({ w: 1000, h: 500 }, { w: 500, h: 1000 })
  expect(pile.items[0].at).toEqual({ cx: 250, cy: 500, angle: 0.1 })
  expect(pile.items[0].print).toEqual(print)
  pile.rescale({ w: 500, h: 1000 }, { w: 250, h: 500 })
  expect(pile.items[0].print).toEqual({ w: 50, h: 30 })
})

test('clear empties the desk', () => {
  const pile = new Pile()
  put(pile, 200, 200)
  pile.clear()
  expect(pile.items).toHaveLength(0)
})

test('a lower limit can be given for large prints', () => {
  const pile = new Pile()
  for (let i = 0; i < 5; i++) put(pile, 200, 200)
  expect(pile.takeMergeable(desk, 2)).toHaveLength(3)
})

test('even at twice the limit, buried photos go before visible ones', () => {
  const pile = new Pile({ maxItems: 2 })
  const visible = put(pile, 200, 200)
  // Each of these lies partly on the visible photo, so none can merge neatly.
  const stack = Array.from({ length: 4 }, () => put(pile, 260, 200))
  expect(ids(pile.takeMergeable(desk))).toEqual([stack[0].id])
  expect(pile.items[0].id).toBe(visible.id)
})
