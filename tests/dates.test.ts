import sharp from 'sharp'
import { expect, test } from 'vitest'
import { readTaken } from '../src/sources/dates.ts'

async function photo(taken?: string): Promise<Blob> {
  const image = sharp({ create: { width: 30, height: 20, channels: 3, background: 'red' } }).jpeg()
  const data = await (taken ? image.withExif({ IFD2: { DateTimeOriginal: taken } }) : image).toBuffer()
  return new Blob([new Uint8Array(data)], { type: 'image/jpeg' })
}

test('reads the date taken as local time', async () => {
  expect(await readTaken(await photo('2026:06:14 00:01:00'))).toBe(new Date(2026, 5, 14, 0, 1).getTime())
})

test.each(['0000:00:00 00:00:00', '2026:13:45 00:00:00', 'yesterday'])('ignores the invalid date %s', async (text) => {
  expect(await readTaken(await photo(text))).toBeNull()
})

test('gives nothing for photos without a date or damaged files', async () => {
  expect(await readTaken(await photo())).toBeNull()
  expect(await readTaken(new Blob(['not a photo']))).toBeNull()
  expect(await readTaken(new Blob([]))).toBeNull()
})
