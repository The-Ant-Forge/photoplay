import type { Page } from '@playwright/test'
import { expect, test } from './test.ts'
import { count, openPage, phase, skip, top, withPile } from './desk.ts'
import { jpeg, makeFolder } from './photos.ts'

test('a photo stored sideways comes out upright, and small photos are not enlarged', async ({ page }) => {
  await openPage(page)
  const bytes = [...(await jpeg(300, 200, 0, 8))]
  const sizes = await page.evaluate(async (data) => {
    const blob = new Blob([new Uint8Array(data)], { type: 'image/jpeg' })
    const { decode } = window.__photoplay
    const [large, small] = [await decode(blob, 2000), await decode(blob, 150)]
    return [large.width, large.height, small.width, small.height]
  }, bytes)
  expect(sizes).toEqual([200, 300, 100, 150])
})

test('clicking a photo opens it and clicking again tosses it back', async ({ page }) => {
  await withPile(page, await makeFolder(5), 3)
  const spot = await top(page)
  await page.mouse.click(spot.x, spot.y)
  expect(await phase(page)).toBe('viewing')
  expect(await count(page)).toBe(2)
  await page.waitForTimeout(500)
  await page.mouse.click(640, 360)
  await expect.poll(() => count(page)).toBe(3)
  expect((await top(page)).photoId).toBe(spot.photoId)
})

test('tapping works the same way @touch', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'needs a touch screen')
  await withPile(page, await makeFolder(5), 3)
  const spot = await top(page)
  await page.touchscreen.tap(spot.x, spot.y)
  await expect.poll(() => phase(page)).toBe('viewing')
  await page.waitForTimeout(500)
  await page.touchscreen.tap(spot.x, spot.y)
  await expect.poll(() => count(page)).toBe(3)
})

test('an open photo still fits after the window changes shape', async ({ page }) => {
  await withPile(page, await makeFolder(5), 2)
  const spot = await top(page)
  await page.mouse.click(spot.x, spot.y)
  await page.waitForTimeout(500)
  await page.setViewportSize({ width: 720, height: 1280 })
  await page.waitForTimeout(300)
  const box = await page.evaluate(() => {
    const { player } = window.__photoplay
    const pose = player.viewedPose()!
    const { print } = player.viewed!.item
    return { cx: pose.cx, cy: pose.cy, w: print.w * pose.scale, h: print.h * pose.scale }
  })
  expect(box.cx).toBeCloseTo(360)
  expect(box.cy).toBeCloseTo(640)
  expect(Math.max(box.w / 720, box.h / 1280)).toBeCloseTo(0.94)
})

test('a lifted photo leaves no copy behind on the desk', async ({ page }) => {
  await withPile(page, await makeFolder(5), 1)
  const spot = await top(page)
  const pixel = () =>
    page.evaluate(({ x, y }) => {
      const canvas = document.querySelector<HTMLCanvasElement>('#desk')!
      const k = canvas.width / canvas.clientWidth
      const copy = document.createElement('canvas')
      const ctx = copy.getContext('2d')!
      ctx.drawImage(canvas, -Math.round(x * k), -Math.round(y * k))
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)]
    }, spot)
  const photo = await pixel()
  // Lift it without opening it, so only the desk is left to look at.
  await page.evaluate(() => {
    const { pile } = window.__photoplay
    pile.lift(pile.items[0].id)
  })
  await page.waitForTimeout(200)
  const bare = await pixel()
  expect(photo).not.toEqual(bare)
  expect(bare).toEqual([0x5b, 0x3a, 0x21])
})

test('Shift shows the name of the open photo, like a subtitle', async ({ page }) => {
  await withPile(page, await makeFolder(3), 2)
  const caption = page.getByTestId('photo-name')
  await page.keyboard.press('Shift')
  await expect(caption).toBeHidden()
  await page.keyboard.press('Shift')

  const spot = await top(page)
  await page.mouse.click(spot.x, spot.y)
  await expect(caption).toBeHidden()
  await page.keyboard.press('Shift')
  await expect(caption).toHaveText('photo - 2.jpg')
  const box = (await caption.boundingBox())!
  expect(box.x + box.width / 2).toBeCloseTo(640, 0)
  expect(box.y).toBeGreaterThan(600)

  // Shift held as part of another shortcut is not a request for the name.
  await page.keyboard.press('Shift+ArrowUp')
  await expect(caption).toBeVisible()
  await page.keyboard.press('Shift')
  await expect(caption).toBeHidden()
  await page.keyboard.press('Shift')
  await page.keyboard.press('Escape')
  await expect(caption).toBeHidden()
})

test('the next photo is not blank after the window gets bigger', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 500 })
  await withPile(page, await makeFolder(12), 7)
  await page.waitForTimeout(300)
  await page.setViewportSize({ width: 1500, height: 1000 })
  await page.waitForTimeout(800)
  await skip(page)
  await expect.poll(() => count(page)).toBe(8)
  const { photoId } = await top(page)
  expect(await page.evaluate((id) => window.__photoplay.prints.get(id) !== null, photoId)).toBe(true)
})

test('a slow double click still leaves the photo open', async ({ page }) => {
  await withPile(page, await makeFolder(5), 3)
  const spot = await top(page)
  await page.mouse.click(spot.x, spot.y)
  await page.waitForTimeout(450)
  await page.mouse.down({ clickCount: 2 })
  await page.mouse.up({ clickCount: 2 })
  await page.waitForTimeout(100)
  expect(await phase(page)).toBe('viewing')
})

/** Drags across the middle of the page with one finger, or with the mouse where there is no touch screen. */
async function swipe(page: Page, by: number, touch: boolean): Promise<void> {
  const { width, height } = page.viewportSize()!
  const [x, y] = [width / 2 - by / 2, height / 2]
  if (!touch) {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + by, y + 5, { steps: 6 })
    return page.mouse.up()
  }
  await page.evaluate(
    ({ x, y, by }) => {
      const desk = document.querySelector('#desk')!
      const send = (type: string, clientX: number) =>
        desk.dispatchEvent(
          new PointerEvent(type, { clientX, clientY: y, pointerId: 7, isPrimary: true, pointerType: 'touch', bubbles: true }),
        )
      send('pointerdown', x)
      for (let i = 1; i <= 6; i++) send('pointermove', x + (by * i) / 6)
      send('pointerup', x + by)
    },
    { x, y, by },
  )
}
const viewed = (page: Page) => page.evaluate(() => window.__photoplay.player.viewed?.item.photoId ?? null)
const nameOf = (page: Page) =>
  page.evaluate(() => {
    const { player, prints } = window.__photoplay
    return player.viewed && prints.photo(player.viewed.item.photoId)!.name
  })

test('swiping an open photo left shows the next one, and right the one before @touch', async ({ page, hasTouch }) => {
  await withPile(page, await makeFolder(5), 2)
  const spot = await top(page)
  if (hasTouch) await page.touchscreen.tap(spot.x, spot.y)
  else await page.mouse.click(spot.x, spot.y)
  await expect.poll(() => nameOf(page)).toBe('photo - 2.jpg')
  await page.waitForTimeout(500)

  await swipe(page, -160, hasTouch)
  await expect.poll(() => nameOf(page)).toBe('photo - 3.jpg')
  await expect.poll(() => count(page)).toBe(2)
  await page.waitForTimeout(500)
  await swipe(page, 160, hasTouch)
  await expect.poll(() => nameOf(page)).toBe('photo - 2.jpg')
  await page.waitForTimeout(500)
  await swipe(page, 160, hasTouch)
  await expect.poll(() => nameOf(page)).toBe('photo - 1.jpg')
  await expect.poll(() => count(page)).toBe(2)
})

test('a small drag leaves the photo open', async ({ page }) => {
  await withPile(page, await makeFolder(5), 2)
  const spot = await top(page)
  await page.mouse.click(spot.x, spot.y)
  await page.waitForTimeout(500)
  await swipe(page, -25, false)
  await page.waitForTimeout(300)
  expect(await viewed(page)).toBe(spot.photoId)
})
