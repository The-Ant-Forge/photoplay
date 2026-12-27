import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { test as base } from '@playwright/test'

export { expect } from '@playwright/test'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
}

/** Hands the browser the built page straight from disk. Local connections can freeze for seconds on some computers. */
export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    await context.route(`${baseURL}**`, async (route) => {
      const file = normalize(decodeURIComponent(route.request().url().slice(baseURL!.length).split('?')[0]) || 'index.html')
      const body = await readFile(join('node_modules/.e2e', file)).catch(() => null)
      await (body ? route.fulfill({ body, contentType: TYPES[extname(file)] ?? 'application/octet-stream' }) : route.fulfill({ status: 404 }))
    })
    await use(context)
  },
})
