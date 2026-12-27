import { expect, test } from './test.ts'
import type { Page } from '@playwright/test'
import { chooseFolder, chooseFrom, count, skip } from './desk.ts'
import { makeFolder } from './photos.ts'

const visit = async (page: Page) => {
  await page.addInitScript(() => delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker)
  await page.goto('./')
}
const box = (page: Page) => page.getByLabel('Password', { exact: true })
const unlock = async (page: Page, password = 'blue kettle') => {
  await box(page).fill(password)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
}

test('the first visit asks for the password and names nothing', async ({ page }) => {
  await visit(page)
  await expect(page.getByRole('heading', { name: 'Family photos' })).toBeVisible()
  await expect(box(page)).toBeFocused()
  expect(await page.content()).not.toContain('easide')
  await expect.poll(() => count(page)).toBe(0)
})

test('a wrong password says so and can be corrected', async ({ page }) => {
  await visit(page)
  await unlock(page, 'blue kettel')
  await expect(page.getByRole('alert')).toHaveText("That password didn't work. Please try again.")
  await expect(box(page)).toHaveValue('blue kettel')
  await unlock(page)
  await expect.poll(() => count(page)).toBe(1)
})

test('losing the connection is not blamed on the password', async ({ page }) => {
  await visit(page)
  await page.route('**/*.bin', (route) => route.abort())
  await unlock(page)
  await expect(page.getByRole('alert')).toHaveText('The photos could not be reached. Check your connection and try again.')
})

test('once unlocked, it stays unlocked until told to forget', async ({ page }) => {
  await visit(page)
  await unlock(page, ' Blue kettle ')
  await expect.poll(() => count(page)).toBe(1)
  await page.reload()
  await expect.poll(() => count(page)).toBe(1)
  await expect(box(page)).toBeHidden()
  await page.keyboard.press('o')
  await expect(page.getByRole('radio', { name: 'Our seaside' })).toBeChecked()
  await page.getByRole('button', { name: 'Forget password on this device' }).click()
  await expect(box(page)).toBeVisible()
  await expect.poll(() => count(page)).toBe(0)
  await page.reload()
  await expect(box(page)).toBeVisible()
})

test('the published border setting is used', async ({ page }) => {
  await visit(page)
  await unlock(page)
  await expect.poll(() => count(page)).toBe(1)
  expect(await page.evaluate(() => window.__photoplay.pile.items[0].style.border.style)).toBe('none')
})

test('a photo that fails to download is skipped and tried again later', async ({ page }) => {
  await visit(page)
  await unlock(page)
  await expect.poll(() => count(page)).toBe(1)
  await page.evaluate(() => window.__photoplay.player.togglePause())
  await page.route('**/*.bin', (route) => route.abort())
  await skip(page)
  await page.waitForTimeout(800)
  await page.unroute('**/*.bin')
  const before = await count(page)
  await skip(page)
  await expect.poll(() => count(page)).toBeGreaterThan(before)
})

test('my own photos need no password and never leave the device', async ({ page, baseURL }) => {
  const sent: string[] = []
  page.on('request', (r) => {
    if (/^(blob|data):/.test(r.url())) return
    if (!r.url().startsWith(baseURL!) || r.method() !== 'GET' || r.postData()) sent.push(`${r.method()} ${r.url()}`)
  })
  await visit(page)
  await chooseFrom(page, page.getByRole('button', { name: 'Use my own photos' }), await makeFolder(3))
  await expect.poll(() => count(page)).toBe(1)
  await skip(page)
  await expect.poll(() => count(page)).toBe(2)
  expect(sent).toEqual([])
  // The browser itself refuses to send anything elsewhere.
  const blocked = await page.evaluate(() =>
    fetch('https://example.com/', { method: 'POST', body: 'photo', mode: 'no-cors' }).then(() => 'sent', () => 'blocked'),
  )
  expect(blocked).toBe('blocked')
})

test('a download that never finishes gives up and says so', async ({ page }) => {
  await page.clock.install()
  await visit(page)
  await page.route('**/*.bin', () => {})
  await unlock(page)
  await expect(page.getByRole('button', { name: 'Unlocking' })).toBeVisible()
  await page.clock.fastForward(31_000)
  await expect(page.getByRole('alert')).toHaveText('The photos could not be reached. Check your connection and try again.')
})

test('unlocking downloads the photo list only once', async ({ page }) => {
  const fetched: string[] = []
  page.on('request', (r) => r.url().endsWith('.bin') && fetched.push(r.url()))
  await visit(page)
  await unlock(page)
  await expect.poll(() => count(page)).toBe(1)
  expect(new Set(fetched).size).toBe(fetched.length)
})

test('a stalled background list does not hold up the photos', async ({ page }) => {
  await page.clock.install()
  await page.route('**/backgrounds/index.json', () => {})
  await visit(page)
  await page.clock.fastForward(11_000)
  await expect(box(page)).toBeVisible()
})

test('a stalled photo index is reported, not mistaken for nothing published', async ({ page }) => {
  await page.clock.install()
  await page.route('**/library/index.json', () => {})
  await visit(page)
  await page.clock.fastForward(11_000)
  await expect(page.getByRole('status')).toHaveText('The family photos could not be reached. Check your connection and reload the page.')
  await expect(page.getByRole('button', { name: 'Add folder' })).toBeVisible()
})

test('the photos either side are ready before a swipe, even if the connection then drops', async ({ page }) => {
  await visit(page)
  await unlock(page)
  await expect.poll(() => count(page)).toBe(1)
  await page.evaluate(() => {
    const { player, pile } = window.__photoplay
    const { cx, cy } = pile.items[0].at
    player.togglePause()
    player.click({ x: cx, y: cy })
  })
  await page.waitForTimeout(1500)
  await page.route('**/*.bin', (route) => route.abort())
  const turned = (step: 1 | -1) =>
    page.evaluate(async (step) => {
      const { player, prints, closeUps } = window.__photoplay
      player.turn(step)
      await new Promise((resolve) => setTimeout(resolve, 50))
      const id = player.viewed?.item.photoId
      return id ? { name: prints.photo(id)!.name, sharp: closeUps.get(id) !== null } : null
    }, step)
  // Three photos, so the one before the first is the last.
  expect(await turned(-1)).toEqual({ name: 'harbour 3.jpg', sharp: true })
})

test('forgetting the password has its own section, only once unlocked', async ({ page }) => {
  await visit(page)
  await page.getByRole('button', { name: 'Use my own photos' }).click()
  const security = page.getByRole('group', { name: 'Security' })
  await expect(page.getByRole('group', { name: 'Desk' })).toBeVisible()
  await expect(security).toBeHidden()
  await page.getByRole('button', { name: 'Unlock family photos' }).click()
  await unlock(page)
  await expect.poll(() => count(page)).toBe(1)
  await page.keyboard.press('o')
  await expect(security.getByRole('button', { name: 'Forget password on this device' })).toBeVisible()
  // The album belongs to the page, so it has no cross.
  await expect(page.getByRole('button', { name: /^Remove/ })).toHaveCount(0)
})

test('someone without the password is told how to start, and that their photos stay put', async ({ page }) => {
  await visit(page)
  const hint = page.getByText('Add a folder of photos to start. They stay on this device.')
  await expect(hint).toBeHidden()
  const waiting = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Use my own photos' }).click()
  await waiting
  // This is what is left on screen if they change their mind about the folder.
  await expect(hint).toBeVisible()
  await chooseFolder(page, await makeFolder(2))
  await expect.poll(() => count(page)).toBe(1)
  await page.keyboard.press('o')
  await expect(hint).toBeHidden()
})

test('leaving the password box with Escape does not open the folder window', async ({ page }) => {
  let opened = false
  page.on('filechooser', () => (opened = true))
  await visit(page)
  await expect(box(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Add folder' })).toBeVisible()
  await page.waitForTimeout(300)
  expect(opened).toBe(false)
})

test('someone who already has a folder goes straight to it', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chrome and Edge remember folders')
  await page.addInitScript(() => {
    Object.assign(window, {
      showDirectoryPicker: async () => {
        sessionStorage.asked = Number(sessionStorage.asked ?? 0) + 1
        const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('Holiday', { create: true })
        const file = await (await folder.getFileHandle('a.png', { create: true })).createWritable()
        await file.write(await new Promise<Blob>((resolve) => document.createElement('canvas').toBlob((b) => resolve(b!))))
        await file.close()
        return folder
      },
    })
    Object.assign(FileSystemDirectoryHandle.prototype, { queryPermission: async () => 'granted', requestPermission: async () => 'granted' })
  })
  const own = page.getByRole('button', { name: 'Use my own photos' })
  const asked = () => page.evaluate(() => sessionStorage.asked)
  const lastShown = (library: string | null) =>
    page.evaluate((library) => {
      const settings = JSON.parse(localStorage.getItem('photoplay-settings')!)
      localStorage.setItem('photoplay-settings', JSON.stringify({ ...settings, library }))
    }, library)
  await page.goto('./')
  await own.click()
  await expect.poll(() => count(page)).toBe(1)
  await expect(page.locator('#options')).toBeHidden()

  for (const library of ['folder:Holiday', null]) {
    await lastShown(library)
    await page.reload()
    await expect.poll(() => count(page)).toBe(1)
    await expect(box(page)).toBeHidden()
  }

  // The family album was on show last time, so the password is wanted, but the folder is still a click away.
  await lastShown('the album')
  await page.reload()
  await expect(box(page)).toBeVisible()
  await own.click()
  await expect.poll(() => count(page)).toBe(1)
  expect(await asked()).toBe('1')
})
