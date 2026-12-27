// Checks that a long run stays smooth and does not use more and more memory.
// Usage: after pnpm e2e has built the page, node e2e/server.ts, then node tools/soak.ts <size %> <photos> <tosses> [photos in the air at once]
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import sharp from 'sharp'

const [size, photos, tosses, atOnce = 16] = process.argv.slice(2).map(Number)
const dir = `node_modules/.soak-${size}`
await mkdir(dir, { recursive: true })
for (let i = 0; i < photos; i++) {
  const background = `hsl(${(i * 37) % 360}, 60%, 50%)`
  const image = sharp({ create: { width: 5472, height: 3648, channels: 3, background } })
  await writeFile(join(dir, `photo ${i}.jpg`), await image.jpeg().toBuffer())
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
page.on('pageerror', (e) => console.log('page error', e.message))
await page.route('**/library/index.json', (route) => route.fulfill({ status: 404 }))
await page.addInitScript((percent) => {
  delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker
  const print = { size: percent / 100, border: { style: 'even', color: '#ffffff', width: 0.04 } }
  localStorage.setItem('photoplay-settings', JSON.stringify({ seconds: 60, order: 'random', perLibrary: { folder: print } }))
}, size)
await page.goto('http://localhost:5199/photoplay/')
const chooser = page.waitForEvent('filechooser')
await page.getByRole('button', { name: 'Choose folder' }).click()
await (await chooser).setFiles(dir)

const cdp = await browser.newBrowserCDPSession()
async function memory(): Promise<number> {
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
  const ids = processInfo.map((p) => p.id).join(',')
  const command = `(Get-Process -Id ${ids} -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum`
  return Math.round(Number(execFileSync('powershell', ['-NoProfile', '-Command', command]).toString()) / 2 ** 20)
}

const STAGES = 6
const start = Date.now()
for (let stage = 1; stage <= STAGES; stage++) {
  const report = await page.evaluate(async ({ count, atOnce }) => {
    const { player, pile } = window.__photoplay
    const frames: number[] = []
    let landed = 0
    let last = performance.now()
    let seen = pile.items.at(-1)?.id ?? 0
    while (landed < count) {
      if (player.flights.length < atOnce) player.skip()
      await new Promise(requestAnimationFrame)
      const now = performance.now()
      frames.push(now - last)
      last = now
      const newest = pile.items.at(-1)?.id ?? 0
      landed += Math.max(0, newest - seen)
      seen = newest
    }
    frames.sort((a, b) => a - b)
    const at = (p: number) => Math.round(frames[Math.floor(frames.length * p)])
    return { pile: pile.items.length, median: at(0.5), p95: at(0.95), worst: at(0.999) }
  }, { count: tosses / STAGES, atOnce })
  console.log(`${size}%`, `stage ${stage}`, JSON.stringify(report), `${await memory()} MB`, `${Math.round((Date.now() - start) / 1000)}s`)
}

const opened = await page.evaluate(() => {
  const { player, pile } = window.__photoplay
  // The oldest photo that still shows somewhere.
  for (const item of pile.items) {
    for (let i = 1; i < 400; i++) {
      const p = { x: item.at.cx + ((i % 20) / 20 - 0.5) * item.print.w, y: item.at.cy + (Math.floor(i / 20) / 20 - 0.5) * item.print.h }
      if (p.x < 0 || p.y < 0 || p.x > 1920 || p.y > 1080 || pile.hit(p)?.id !== item.id) continue
      player.click(p)
      return player.viewed?.item.photoId === item.photoId
    }
  }
  return false
})
console.log(`${size}%`, 'oldest visible photo opens:', opened)
await browser.close()
