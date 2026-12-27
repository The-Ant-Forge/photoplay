import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { download, DownloadError, MissingError } from '../src/download.ts'

/** A connection that sends one piece every `gapMs`, or stops for good after `pieces`. */
function connection(pieces: number, gapMs: number, ends: boolean): typeof fetch {
  return async (_url, init) =>
    new Response(
      new ReadableStream({
        async start(controller) {
          init!.signal!.addEventListener('abort', () => controller.error(new Error('stopped')))
          for (let i = 0; i < pieces; i++) {
            await new Promise((resolve) => setTimeout(resolve, gapMs))
            controller.enqueue(new Uint8Array([i]))
          }
          if (ends) controller.close()
        },
      }),
    )
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('a slow but steady download is allowed to finish', async () => {
  vi.stubGlobal('fetch', connection(5, 20_000, true))
  const result = download('photo', 30_000).then((blob) => blob.size, () => 'gave up')
  await vi.advanceTimersByTimeAsync(110_000)
  expect(await result).toBe(5)
})

test('a download that stops partway is given up', async () => {
  vi.stubGlobal('fetch', connection(1, 1000, false))
  const result = download('photo', 30_000).catch((error: unknown) => error)
  await vi.advanceTimersByTimeAsync(32_000)
  expect(await result).toBeInstanceOf(DownloadError)
})

test('a missing file is told apart from a bad connection', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
  await expect(download('photo')).rejects.toBeInstanceOf(MissingError)
})
