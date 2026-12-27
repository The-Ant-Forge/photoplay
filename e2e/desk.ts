import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import type { Pile } from '../src/pile.ts'
import type { Player } from '../src/player.ts'
import type { CloseUps } from '../src/close-ups.ts'
import type { Prints } from '../src/prints.ts'
import type { decode } from '../src/sources/decode.ts'

type Debug = { player: Player; pile: Pile; prints: Prints; closeUps: CloseUps; decode: typeof decode }
declare global {
  interface Window {
    __photoplay: Debug
  }
}

export const count = (page: Page) => page.evaluate(() => window.__photoplay?.pile.items.length ?? -1)
export const phase = (page: Page) => page.evaluate(() => window.__photoplay.player.phase)
export const skip = (page: Page) => page.evaluate(() => window.__photoplay.player.skip())
export const top = (page: Page) =>
  page.evaluate(() => {
    const { at, photoId } = window.__photoplay.pile.items.at(-1)!
    return { x: at.cx, y: at.cy, photoId }
  })

export async function openPage(page: Page): Promise<void> {
  // Tests cannot work the system folder window, so use the picker other browsers get.
  await page.addInitScript(() => delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker)
  // These tests are about the desk, so start as if nothing has been published.
  await page.route('**/library/index.json', (route) => route.fulfill({ status: 404 }))
  await page.goto('./')
  await expect(page.getByRole('complementary', { name: 'Options' })).toBeVisible()
}

export async function chooseFolder(page: Page, dir: string): Promise<void> {
  const button = page.getByRole('button', { name: 'Add folder' })
  if (!(await button.isVisible())) await page.keyboard.press('o')
  await chooseFrom(page, button, dir)
}

/** Clicks a button that opens the folder window straight away, and picks this folder. */
export async function chooseFrom(page: Page, button: Locator, dir: string): Promise<void> {
  const waiting = page.waitForEvent('filechooser')
  await button.click()
  const chooser = await waiting
  const byFolder = await chooser.element().evaluate((input) => (input as HTMLInputElement).webkitdirectory)
  await chooser.setFiles(byFolder ? dir : (await readdir(dir)).map((name) => join(dir, name)))
}

/** Lands this many photos, then pauses. */
export async function withPile(page: Page, dir: string, landed: number): Promise<void> {
  await openPage(page)
  await chooseFolder(page, dir)
  for (let i = 1; i <= landed; i++) {
    if (i > 1) await skip(page)
    await expect.poll(() => count(page)).toBe(i)
  }
  await page.evaluate(() => window.__photoplay.player.togglePause())
}
