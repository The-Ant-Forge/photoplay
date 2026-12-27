import { expect, test } from './test.ts'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { chooseFolder, count, openPage, skip, withPile } from './desk.ts'
import { jpeg, makeFolder } from './photos.ts'

const paused = (page: import('@playwright/test').Page) => page.evaluate(() => window.__photoplay.player.paused)

test('settings survive a reload', async ({ page }) => {
  await openPage(page)
  await page.locator('[data-order]').selectOption('random')
  await expect(page.locator('[data-direction]')).toBeHidden()
  await page.locator('[data-tilt]').fill('30')
  await page.reload()
  await expect(page.locator('[data-order]')).toHaveValue('random')
  await expect(page.locator('[data-tilt]')).toHaveValue('30')
})

test('shortcut keys work, but not while using a control', async ({ page }) => {
  await withPile(page, await makeFolder(3), 2)
  await page.keyboard.press('Space')
  expect(await paused(page)).toBe(false)
  await page.keyboard.press('o')
  await page.locator('[data-tilt]').focus()
  await page.keyboard.press('Space')
  expect(await paused(page)).toBe(false)
  await page.getByRole('button', { name: 'Close options' }).focus()
  await page.keyboard.press('Control+c')
  expect(await count(page)).toBeGreaterThanOrEqual(2)
  await page.keyboard.press('Space')
  await expect(page.getByRole('complementary', { name: 'Options' })).toBeHidden()
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  await page.mouse.click(5, 5)
  await page.keyboard.press('c')
  await expect.poll(() => count(page)).toBeLessThanOrEqual(1)
})

test('a new border applies to the next photo and not to those already down', async ({ page }) => {
  await withPile(page, await makeFolder(3), 1)
  await page.keyboard.press('o')
  await page.locator('[data-border]').selectOption('polaroid')
  await page.getByRole('button', { name: 'Cream' }).click()
  await skip(page)
  await expect.poll(() => count(page)).toBe(2)
  const borders = await page.evaluate(() => window.__photoplay.pile.items.map((i) => i.style.border))
  expect(borders).toMatchObject([
    { style: 'even', color: '#ffffff' },
    { style: 'polaroid', color: '#f3ead7' },
  ])
})

test('my own background picture is still there after a reload', async ({ page }) => {
  const dir = await makeFolder(1)
  const picture = join(dir, 'desk.jpg')
  await writeFile(picture, await jpeg(400, 300, 220))
  const corner = () =>
    page.evaluate(() => {
      const copy = document.createElement('canvas').getContext('2d')!
      copy.drawImage(document.querySelector<HTMLCanvasElement>('#desk')!, 0, 0)
      const [r, , b] = copy.getImageData(3, 3, 1, 1).data
      return b > r ? 'picture' : 'plain'
    })
  await openPage(page)
  expect(await corner()).toBe('plain')
  const waiting = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Use my own picture' }).click()
  await (await waiting).setFiles(picture)
  await expect.poll(corner).toBe('picture')
  await page.reload()
  await expect.poll(corner).toBe('picture')
})

test('changing library clears the desk', async ({ page }) => {
  await withPile(page, await makeFolder(3), 3)
  await chooseFolder(page, await makeFolder(1))
  await expect.poll(() => count(page)).toBeLessThanOrEqual(1)
})

test('the panel fits a phone without scrolling sideways @touch', async ({ page }) => {
  await openPage(page)
  const panel = page.getByRole('complementary', { name: 'Options' })
  await expect(panel).toBeVisible()
  const sizes = await panel.evaluate((el) => {
    const inner = el.querySelector('.scroll')!
    return { left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right, over: inner.scrollWidth - inner.clientWidth }
  })
  expect(sizes.left).toBeGreaterThanOrEqual(0)
  expect(sizes.right).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(sizes.over).toBe(0)
})

test.describe('background size', () => {
  // Actual size follows real screen pixels, so fix how many there are.
  test.use({ deviceScaleFactor: 1 })

  test('the background can fill, fit, or repeat at its actual size', async ({ page }) => {
    // Red on the left half and blue on the right, 200 x 200.
    const left = await jpeg(100, 200, 0)
    const picture = join(await makeFolder(1), 'desk.jpg')
    await sharp(await jpeg(200, 200, 240)).composite([{ input: left, left: 0, top: 0 }]).jpeg().toFile(picture)
    const colours = () =>
      page.evaluate(() => {
        const copy = document.createElement('canvas')
        copy.width = 1280
        copy.height = 720
        const ctx = copy.getContext('2d')!
        ctx.drawImage(document.querySelector<HTMLCanvasElement>('#desk')!, 0, 0, 1280, 720)
        return [20, 590, 690].map((x) => {
          const [r, g, b] = ctx.getImageData(x, 360, 1, 1).data
          return r > 150 ? 'red' : b > 150 ? 'blue' : g > 40 ? 'desk' : 'other'
        })
      })
    await openPage(page)
    const waiting = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Use my own picture' }).click()
    await (await waiting).setFiles(picture)
    await expect.poll(colours).toEqual(['red', 'red', 'blue'])
    await page.locator('[data-fit]').selectOption('fit')
    await expect.poll(colours).toEqual(['desk', 'red', 'blue'])
    await page.locator('[data-fit]').selectOption('percent')
    await page.locator('[data-percent]').fill('400')
    await expect.poll(colours).toEqual(['blue', 'red', 'blue'])
    await page.locator('[data-fit]').selectOption('actual')
    await expect(page.locator('[data-percent]')).toBeHidden()
    await expect.poll(colours).toEqual(['red', 'red', 'blue'])
  })
})

test('one button steps the theme through automatic, light and dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await openPage(page)
  const button = page.locator('[data-theme-button]')
  const isDark = () =>
    page.locator('#options').evaluate((el) => {
      const probe = document.createElement('canvas').getContext('2d')!
      probe.fillStyle = getComputedStyle(el).backgroundColor
      probe.fillRect(0, 0, 1, 1)
      return probe.getImageData(0, 0, 1, 1).data[0] < 128
    })
  await expect(button).toHaveAccessibleName('Theme: automatic')
  expect(await isDark()).toBe(true)
  await button.click()
  await expect(button).toHaveAccessibleName('Theme: light')
  expect(await isDark()).toBe(false)
  await button.click()
  await expect(button).toHaveAccessibleName('Theme: dark')
  await page.emulateMedia({ colorScheme: 'light' })
  expect(await isDark()).toBe(true)
  await page.reload()
  await expect(button).toHaveAccessibleName('Theme: dark')
  await button.click()
  await expect(button).toHaveAccessibleName('Theme: automatic')
  expect(await isDark()).toBe(false)
})

test('clicking the desk closes the options without picking up a photo @touch', async ({ page, hasTouch }) => {
  await withPile(page, await makeFolder(3), 2)
  const panel = page.getByRole('complementary', { name: 'Options' })
  if (!(await panel.isVisible())) await page.keyboard.press('o')
  await expect(panel).toBeVisible()
  // Put a photo where the click will land, clear of the panel.
  const spot = { x: 100, y: 100 }
  await page.evaluate(({ x, y }) => {
    const { pile } = window.__photoplay
    const { id, ...item } = pile.items.at(-1)!
    pile.lift(id)
    pile.land({ ...item, at: { cx: x, cy: y, angle: 0 } })
  }, spot)
  const press = () => (hasTouch ? page.touchscreen.tap(spot.x, spot.y) : page.mouse.click(spot.x, spot.y))
  await press()
  await expect(panel).toBeHidden()
  expect(await page.evaluate(() => window.__photoplay.player.phase)).toBe('tossing')
  await page.waitForTimeout(500)
  await press()
  await expect.poll(() => page.evaluate(() => window.__photoplay.player.phase)).toBe('viewing')
})

test('the buttons along the top say what they do, and pause turns into play', async ({ page }) => {
  await withPile(page, await makeFolder(3), 1)
  await page.keyboard.press('o')
  const bar = page.getByRole('toolbar', { name: 'Controls' })
  const names = () => bar.getByRole('button').evaluateAll((all) => all.map((b) => [b.ariaLabel, b.hasAttribute('title')]))
  const all = await names()
  expect(all.map(([name]) => name).filter((name) => name !== 'Full screen')).toEqual([
    'Play', 'Next photo', 'Clear the desk', 'Theme: automatic', 'Close options',
  ])
  for (const [, hasTip] of all) expect(hasTip).toBe(true)
  await bar.getByRole('button', { name: 'Play' }).click()
  await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible()
  expect(await paused(page)).toBe(false)
  await bar.getByRole('button', { name: 'Close options' }).click()
  await expect(bar).toBeHidden()
})

test('the options end with a link to the code', async ({ page }) => {
  await openPage(page)
  const link = page.getByRole('link', { name: 'PhotoPlay on GitHub' })
  await expect(link).toHaveAttribute('href', 'https://github.com/The-Ant-Forge/photoplay')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', /noreferrer/)
})

test('every button without words shows what it does on hover', async ({ page }) => {
  await openPage(page)
  await chooseFolder(page, await makeFolder(1))
  if (!(await page.locator('#options').isVisible())) await page.keyboard.press('o')
  const silent = await page.locator('#options').evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>('button, input[type=color]')].filter((b) => !b.title && !/\w{2}/.test(b.textContent!)).map((b) => b.outerHTML),
  )
  expect(silent).toEqual([])
})
