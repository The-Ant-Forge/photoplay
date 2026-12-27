import { copyFile, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, test } from './test.ts'
import { chooseFolder, count, openPage, skip } from './desk.ts'
import { makeFolder } from './photos.ts'

const SAMPLE = 'e2e/fixtures/sample.heic'

test('damaged photos are skipped with a note', async ({ page }) => {
  const dir = await makeFolder(2)
  await writeFile(join(dir, 'a broken.jpg'), 'not a photo')
  await openPage(page)
  await chooseFolder(page, dir)
  await expect.poll(() => count(page)).toBe(1)
  await skip(page)
  await skip(page)
  await expect(page.getByRole('status')).toHaveText('1 photo could not be read')
})

test('a folder without photos says so and keeps the current photos', async ({ page }) => {
  await openPage(page)
  await chooseFolder(page, await makeFolder(2))
  await expect.poll(() => count(page)).toBe(1)
  const empty = await mkdtemp(join(tmpdir(), 'photoplay-'))
  await writeFile(join(empty, 'notes.txt'), 'hello')
  await chooseFolder(page, empty)
  await expect(page.getByRole('status')).toHaveText('No photos found in that folder')
  expect(await count(page)).toBe(1)
})

test('a folder where nothing can be read says so', async ({ page }) => {
  const dir = await mkdtemp(join(tmpdir(), 'photoplay-'))
  await writeFile(join(dir, 'broken.jpg'), 'not a photo')
  await openPage(page)
  await chooseFolder(page, dir)
  await expect(page.getByRole('status')).toHaveText('None of the photos in that folder could be read')
})

test('an iPhone HEIC photo opens the right way up', async ({ page }) => {
  await openPage(page)
  const bytes = [...(await readFile(SAMPLE))]
  const result = await page.evaluate(async (data) => {
    const bitmap = await window.__photoplay.decode(new Blob([new Uint8Array(data)]), 2000)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const strongest = (y: number) => {
      const [r, , b] = ctx.getImageData(40, y, 1, 1).data
      return r > b ? 'red' : 'blue'
    }
    return [bitmap.width, bitmap.height, strongest(20), strongest(100)]
  }, bytes)
  expect(result).toEqual([80, 120, 'red', 'blue'])
})

test('a folder of HEIC photos reaches the desk', async ({ page }) => {
  const dir = await mkdtemp(join(tmpdir(), 'photoplay-'))
  await copyFile(SAMPLE, join(dir, 'IMG_0001.HEIC'))
  await openPage(page)
  await chooseFolder(page, dir)
  await expect.poll(() => count(page), { timeout: 15_000 }).toBe(1)
})

test('the offer to reopen a folder goes away once another is chosen', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chrome and Edge remember folders')
  await openPage(page)
  await chooseFolder(page, await makeFolder(2))
  await expect.poll(() => count(page)).toBe(1)
  await page.evaluate(async () => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('Holiday', { create: true })
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('photoplay', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('values')
      request.onsuccess = () => resolve(request.result)
    })
    // As saved before there could be several folders.
    const values = db.transaction('values', 'readwrite').objectStore('values')
    values.delete('folders')
    await new Promise((resolve) => (values.put(folder, 'folder').onsuccess = resolve))
    db.close()
    const settings = JSON.parse(localStorage.getItem('photoplay-settings')!)
    localStorage.setItem('photoplay-settings', JSON.stringify({ ...settings, library: 'folder' }))
  })
  await page.addInitScript(() => {
    Object.assign(FileSystemDirectoryHandle.prototype, { queryPermission: async () => 'prompt' })
  })
  await page.reload()
  const offer = page.getByRole('button', { name: 'Open Holiday' })
  await expect(offer).toBeVisible()
  await chooseFolder(page, await makeFolder(2))
  await expect.poll(() => count(page)).toBe(1)
  await expect(offer).toBeHidden()
})

test('several folders can be added, switched between and removed', async ({ page }) => {
  await openPage(page)
  const [one, two] = [await makeFolder(1), await makeFolder(2)]
  const row = (dir: string) => page.getByRole('radio', { name: basename(dir) })
  const showing = () => page.evaluate(() => [...document.querySelectorAll<HTMLInputElement>('[name=library]')].findIndex((r) => r.checked))
  await chooseFolder(page, one)
  // The options close once there is something to show.
  await expect(page.locator('#options')).toBeHidden()
  await page.keyboard.press('o')
  await expect(row(one)).toBeChecked()
  await chooseFolder(page, two)
  await expect(row(two)).toBeChecked()
  await row(one).check()
  await expect.poll(showing).toBe(0)
  await expect.poll(() => count(page)).toBe(1)

  // Removing the one on show moves on to the other.
  await page.getByRole('button', { name: `Remove ${basename(one)}` }).click()
  await expect(row(one)).toHaveCount(0)
  await expect(row(two)).toBeChecked()
  await expect.poll(() => count(page)).toBe(1)
  await page.getByRole('button', { name: `Remove ${basename(two)}` }).click()
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expect(page.getByText('Add a folder of photos to start')).toBeVisible()
  await page.waitForTimeout(600)
  expect(await count(page)).toBe(0)
})

test('every added folder is still listed on the next visit', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chrome and Edge remember folders')
  await page.route('**/library/index.json', (route) => route.fulfill({ status: 404 }))
  // Stand in for the system folder window with folders the browser keeps for the page.
  await page.addInitScript(() => {
    const wanted = ['Holiday', 'Garden', 'Holiday']
    let next = 0
    Object.assign(window, {
      showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle(wanted[next++]),
    })
    Object.assign(FileSystemDirectoryHandle.prototype, { queryPermission: async () => 'granted', requestPermission: async () => 'granted' })
  })
  await page.goto('./')
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    for (const name of ['Holiday', 'Garden']) {
      const folder = await root.getDirectoryHandle(name, { create: true })
      const file = await (await folder.getFileHandle(`${name}.png`, { create: true })).createWritable()
      const canvas = document.createElement('canvas')
      await file.write(await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!))))
      await file.close()
    }
  })
  const radio = (name: string) => page.getByRole('radio', { name })
  const add = async () => {
    const button = page.getByRole('button', { name: 'Add folder' })
    if (!(await button.isVisible())) await page.keyboard.press('o')
    await button.click()
  }
  await add()
  await expect(page.locator('#options')).toBeHidden()
  await page.keyboard.press('o')
  await expect(radio('Holiday')).toBeChecked()
  await add()
  await expect(radio('Garden')).toBeChecked()
  // Adding one that is already there only selects it.
  await add()
  await expect(radio('Holiday')).toBeChecked()
  await expect(page.getByRole('radio')).toHaveCount(2)

  await page.reload()
  await expect.poll(() => count(page)).toBe(1)
  await page.keyboard.press('o')
  await expect(radio('Holiday')).toBeChecked()
  await radio('Garden').check()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('photoplay-settings')!).library)).toBe('folder:Garden')
  await page.getByRole('button', { name: 'Remove Holiday' }).click()
  await expect(page.getByRole('radio')).toHaveCount(1)
  await page.reload()
  await expect.poll(() => count(page)).toBe(1)
  await page.keyboard.press('o')
  await expect(radio('Garden')).toBeChecked()
  await expect(page.getByRole('radio')).toHaveCount(1)
})
