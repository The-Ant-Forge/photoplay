import { expect, test } from 'vitest'
import type { Size } from '../src/geometry.ts'
import { TOSS_MS } from '../src/motion.ts'
import { Pile } from '../src/pile.ts'
import { Player, type NextPhoto, type PlayerDeps } from '../src/player.ts'
import { seeded } from '../src/random.ts'

const INTERVAL = 5000

function setup(next?: () => Promise<NextPhoto | null>, beside?: PlayerDeps['beside']) {
  let count = 0
  let calls = 0
  let desk: Size = { w: 1280, h: 720 }
  const pile = new Pile()
  const player = new Player({
    next: () => {
      calls++
      return next ? next() : Promise.resolve({ photoId: `p${++count}`, natural: { w: 300, h: 200 } })
    },
    beside:
      beside ??
      ((id, step) => Promise.resolve({ photoId: `p${Number(id.slice(1)) + step}`, natural: { w: 300, h: 200 } })),
    pile,
    desk: () => desk,
    style: () => ({ size: 0.35, border: { style: 'even', color: '#fff', width: 0.04 }, shadow: 0.4 }),
    maxTilt: () => 0.2,
    intervalMs: () => INTERVAL,
    rng: seeded(1),
  })
  /** Runs in 50 ms frames, letting photo loads finish between them. */
  const run = async (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      player.tick(50)
      await Promise.resolve()
      await Promise.resolve()
    }
  }
  const tossed = () => pile.items.length + player.flights.length
  const open = () => {
    const { cx, cy } = pile.items.at(-1)!.at
    player.click({ x: cx, y: cy })
  }
  return { player, pile, run, tossed, open, calls: () => calls, setDesk: (d: Size) => (desk = d) }
}

test('photos are tossed at once, then once per interval', async () => {
  const { run, tossed, pile } = setup()
  await run(200)
  expect(tossed()).toBe(1)
  await run(TOSS_MS + 100)
  expect(pile.items).toHaveLength(1)
  await run(INTERVAL - TOSS_MS - 600)
  expect(tossed()).toBe(1)
  await run(600)
  expect(tossed()).toBe(2)
})

test('a long sleep does not cause a burst of photos', async () => {
  const { player, run, tossed } = setup()
  await run(200)
  player.tick(3_600_000)
  await run(100)
  expect(tossed()).toBe(1)
})

test('clicking a photo opens it and stops the tossing', async () => {
  const { player, pile, run, open } = setup()
  await run(2000)
  open()
  expect(player.phase).toBe('viewing')
  expect(player.viewed?.item.photoId).toBe('p1')
  expect(pile.items).toHaveLength(0)
  await run(60_000)
  expect(player.flights).toHaveLength(0)
})

test('clicking bare desk does nothing', async () => {
  const { player, run } = setup()
  await run(2000)
  player.click({ x: -50, y: -50 })
  expect(player.phase).toBe('tossing')
})

test('a photo in the air still lands while another is open', async () => {
  const { player, pile, run, open } = setup()
  await run(INTERVAL + 300)
  expect(player.flights).toHaveLength(1)
  open()
  await run(TOSS_MS)
  expect(pile.items.map((i) => i.photoId)).toEqual(['p2'])
})

test('a double click opens the photo and leaves it open', async () => {
  const { player, run, open } = setup()
  await run(2000)
  open()
  await run(300)
  player.click({ x: 640, y: 360 })
  expect(player.phase).toBe('viewing')
  await run(100)
  player.click({ x: 640, y: 360 })
  expect(player.phase).toBe('tossing')
})

test('a returned photo lands on top somewhere new and tossing resumes', async () => {
  const { player, pile, run, open, tossed } = setup()
  await run(INTERVAL * 3 + 1500)
  const before = pile.items.at(-1)!
  open()
  await run(500)
  player.click({ x: 5, y: 5 })
  await run(TOSS_MS + 100)
  const top = pile.items.at(-1)!
  expect(top.photoId).toBe(before.photoId)
  expect(top.at).not.toEqual(before.at)
  const count = tossed()
  await run(INTERVAL)
  expect(tossed()).toBe(count + 1)
})

test('returning a photo does not undo a pause', async () => {
  const { player, run, open, tossed } = setup()
  await run(2000)
  player.togglePause()
  open()
  await run(500)
  expect(player.escape()).toBe(true)
  await run(INTERVAL * 3)
  expect(player.paused).toBe(true)
  expect(tossed()).toBe(1)
})

test('escape reports when there is nothing to return', async () => {
  const { player, run } = setup()
  await run(2000)
  expect(player.escape()).toBe(false)
})

test('skip tosses the next photo now, even when paused', async () => {
  const { player, run, tossed } = setup()
  await run(2000)
  player.togglePause()
  player.skip()
  await run(100)
  expect(tossed()).toBe(2)
  await run(INTERVAL * 2)
  expect(tossed()).toBe(2)
})

test('skip while viewing only returns the photo', async () => {
  const { player, run, open, tossed } = setup()
  await run(2000)
  open()
  await run(500)
  player.skip()
  await run(1500)
  expect(player.phase).toBe('tossing')
  expect(tossed()).toBe(1)
})

test('a photo still loading when the desk is reset never lands', async () => {
  let deliver!: (p: NextPhoto) => void
  let first = true
  const { player, run, pile } = setup(() => {
    if (!first) return Promise.resolve({ photoId: 'new', natural: { w: 3, h: 2 } })
    first = false
    return new Promise((resolve) => (deliver = resolve))
  })
  await run(100)
  player.reset()
  deliver({ photoId: 'old', natural: { w: 3, h: 2 } })
  await run(INTERVAL * 2)
  expect(pile.items.map((i) => i.photoId)).not.toContain('old')
  expect(pile.items.length).toBeGreaterThan(0)
})

test('with nothing to show it asks at most once per interval', async () => {
  const { run, calls } = setup(() => Promise.resolve(null))
  await run(INTERVAL * 4)
  expect(calls()).toBeLessThanOrEqual(5)
  expect(calls()).toBeGreaterThanOrEqual(3)
})

test('skip with nothing to show asks only once', async () => {
  const { player, run, calls } = setup(() => Promise.resolve(null))
  await run(200)
  const before = calls()
  player.skip()
  await run(1000)
  expect(calls()).toBe(before + 1)
})

test('a failed load does not stop later photos', async () => {
  let n = 0
  const { run, tossed } = setup(() =>
    n++ === 0 ? Promise.reject(new Error('offline')) : Promise.resolve({ photoId: 'ok', natural: { w: 3, h: 2 } }),
  )
  await run(INTERVAL + 1000)
  expect(tossed()).toBe(1)
})

test('resizing keeps landed, flying and open photos in proportion', async () => {
  const { player, pile, run, open, setDesk } = setup()
  await run(INTERVAL * 2 + 300)
  open()
  const landed = pile.items[0].at
  const target = player.flights[0].item.at
  setDesk({ w: 640, h: 360 })
  player.resized({ w: 1280, h: 720 }, { w: 640, h: 360 })
  expect(pile.items[0].at.cx).toBeCloseTo(landed.cx / 2)
  expect(player.flights[0].item.at.cx).toBeCloseTo(target.cx / 2)
  expect(player.viewed!.item.print.w).toBeCloseTo((720 * 0.35) / 2)
})

test('a double click on an open photo puts it back without opening another', async () => {
  const { player, pile, run, open } = setup()
  await run(INTERVAL * 3 + 1500)
  open()
  await run(1000)
  const under = pile.items.at(-1)!.at
  player.click({ x: under.cx, y: under.cy })
  await run(150)
  player.click({ x: under.cx, y: under.cy })
  expect(player.phase).toBe('tossing')
})

test('the photo waiting to be tossed is known, so its picture can be kept', async () => {
  const { player, run } = setup()
  await run(2000)
  expect(player.waiting).toBe('p2')
})

test('turning to the next photo tosses this one back and opens the next', async () => {
  const { player, pile, run, open } = setup()
  await run(2000)
  open()
  await run(500)
  player.turn(1)
  expect(player.flights.map((f) => f.item.photoId)).toEqual(['p1'])
  await run(TOSS_MS + 100)
  expect(player.viewed?.item.photoId).toBe('p2')
  expect(pile.items.map((i) => i.photoId)).toEqual(['p1'])
  await run(INTERVAL * 3)
  expect(player.viewed?.item.photoId).toBe('p2')
})

test('a photo already on the desk is picked up from there, not copied', async () => {
  const { player, pile, run, open } = setup()
  await run(INTERVAL + 1500)
  open()
  expect(player.viewed?.item.photoId).toBe('p2')
  await run(500)
  player.turn(-1)
  await run(1000)
  expect(player.viewed?.item.photoId).toBe('p1')
  expect(pile.items.map((i) => i.photoId)).toEqual(['p2'])
})

test('turning straight back catches the photo in the air without a jump', async () => {
  const { player, run, open } = setup()
  await run(2000)
  open()
  await run(500)
  player.turn(1)
  await run(50)
  const flying = player.poseOf(player.flights[0])
  player.turn(-1)
  await Promise.resolve()
  await Promise.resolve()
  expect(player.viewed?.item.photoId).toBe('p1')
  expect(player.viewedPose()!.scale).toBeCloseTo(flying.scale)
  expect(player.viewedPose()!.cx).toBeCloseTo(flying.cx)
  expect(player.flights.map((f) => f.item.photoId)).toEqual(['p2'])
})

test('a photo reached by turning is not tossed again right after', async () => {
  const { player, run, open } = setup()
  await run(2000)
  expect(player.waiting).toBe('p2')
  open()
  await run(500)
  player.turn(1)
  await run(500)
  expect(player.waiting).toBeNull()
})

test('no photos are tossed while the next one loads, and Escape stops waiting for it', async () => {
  let deliver!: (p: NextPhoto) => void
  const { player, run, open, tossed } = setup(undefined, () => new Promise((resolve) => (deliver = resolve)))
  await run(2000)
  open()
  await run(500)
  player.turn(1)
  await run(INTERVAL * 2)
  expect(tossed()).toBe(1)
  expect(player.phase).toBe('viewing')
  expect(player.escape()).toBe(true)
  deliver({ photoId: 'late', natural: { w: 3, h: 2 } })
  await run(500)
  expect(player.viewed).toBeNull()
  await run(INTERVAL)
  expect(tossed()).toBe(2)
})

test('if there is no other photo, turning just puts this one back', async () => {
  const { player, run, open, tossed } = setup(undefined, () => Promise.resolve(null))
  await run(2000)
  open()
  await run(500)
  player.turn(1)
  await run(1000)
  expect(player.phase).toBe('tossing')
  expect(tossed()).toBe(1)
})

test('an open photo follows the finger and settles back when let go', async () => {
  const { player, run, open } = setup()
  await run(2000)
  open()
  await run(500)
  player.drag(-40)
  await run(200)
  expect(player.viewedPose()!.cx).toBeCloseTo(600)
  player.release()
  await run(600)
  expect(player.viewedPose()!.cx).toBeCloseTo(640, 0)
  expect(player.phase).toBe('viewing')
})
