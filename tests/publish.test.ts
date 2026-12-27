import { mkdir, mkdtemp, readdir, readFile, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { expect, test } from 'vitest'
import { decrypt, deriveKey } from '../src/crypto.ts'
import type { Manifest, PublicIndex } from '../src/sources/published.ts'
import { publish, type PublishConfig } from '../tools/publish.ts'

const PASSWORD = 'blue kettle'

async function setup() {
  const photosDir = await mkdtemp(join(tmpdir(), 'photos-'))
  const out = await mkdtemp(join(tmpdir(), 'public-'))
  const image = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#a33' } }).jpeg()
  await mkdir(join(photosDir, 'Seaside prints'))
  await mkdir(join(photosDir, 'Private stuff'))
  await mkdir(join(photosDir, 'Backgrounds'))
  const seaside = (name: string) => join(photosDir, 'Seaside prints', name)
  await image(4000, 3000).withExif({ IFD2: { DateTimeOriginal: '2026:06:14 00:01:00' } }).toFile(seaside('harbour wall.jpg'))
  await image(1260, 2000).toFile(seaside('ice cream.jpg'))
  await utimes(seaside('ice cream.jpg'), 1000, 1000)
  await image(300, 200).withMetadata({ orientation: 8 }).toFile(seaside('sideways.jpg'))
  await writeFile(seaside('Thumbs.db'), 'not a photo')
  await image(50, 50).toFile(join(photosDir, 'Private stuff', 'secret.jpg'))
  await image(5000, 2500).withExif({ IFD0: { Make: 'Camera' } }).toFile(join(photosDir, 'Backgrounds', 'table.jpg'))
  const config: PublishConfig = {
    photosDir,
    libraries: [{ folder: 'Seaside prints', name: 'Our seaside', border: 'none' }],
    backgrounds: [{ file: 'table.jpg', name: 'Wooden table' }],
  }
  return { photosDir, out, config, seaside }
}

const readIndex = async (out: string): Promise<PublicIndex> =>
  JSON.parse(await readFile(join(out, 'library', 'index.json'), 'utf8'))

async function unlock(out: string, password = PASSWORD) {
  const index = await readIndex(out)
  const key = await deriveKey(password, new Uint8Array(Buffer.from(index.salt, 'base64')), index.iterations)
  const open = async (file: string) => Buffer.from(await decrypt(key, new Uint8Array(await readFile(join(out, 'library', file)))))
  const manifest: Manifest = JSON.parse((await open(index.manifest)).toString())
  return { index, open, manifest }
}

test('photos come out shrunk, upright and without hidden details', async () => {
  const { out, config } = await setup()
  expect(await publish(config, PASSWORD, out)).toEqual({ libraries: 1, photos: 3 })
  const { manifest, open, index } = await unlock(out)
  expect(index.iterations).toBeGreaterThanOrEqual(600_000)
  expect(manifest.libraries[0]).toMatchObject({ name: 'Our seaside', defaultBorder: 'none' })
  const photos = manifest.libraries[0].photos
  const sizes: Record<string, number[]> = {}
  for (const photo of photos) {
    const { width, height, exif } = await sharp(await open(photo.file)).metadata()
    expect(exif).toBeUndefined()
    sizes[photo.name] = [width, height]
  }
  expect(sizes).toEqual({ 'harbour wall.jpg': [2000, 1500], 'ice cream.jpg': [1260, 2000], 'sideways.jpg': [200, 300] })
  expect(photos.find((p) => p.name === 'harbour wall.jpg')!.taken).toBe(new Date(2026, 5, 14, 0, 1).getTime())
  expect(photos.find((p) => p.name === 'ice cream.jpg')).toMatchObject({ taken: null, modified: 1_000_000 })
})

test('published files give nothing away', async () => {
  const { out, config } = await setup()
  await publish(config, PASSWORD, out)
  const files = await readdir(join(out, 'library'))
  expect(files).toHaveLength(5)
  for (const file of files) {
    expect(file).toMatch(/^(index\.json|[0-9a-f]{32}\.bin)$/)
    const data = await readFile(join(out, 'library', file))
    for (const word of ['easide', 'harbour', 'ice cream', 'secret', 'Private', PASSWORD]) expect(data.includes(word)).toBe(false)
  }
})

test('backgrounds are shrunk and lose their hidden details', async () => {
  const { out, config } = await setup()
  await publish(config, PASSWORD, out)
  const list = JSON.parse(await readFile(join(out, 'backgrounds', 'index.json'), 'utf8'))
  expect(list).toEqual([{ id: 'wooden-table', name: 'Wooden table', file: 'background-1.jpg', localOnly: false }])
  const { width, exif } = await sharp(join(out, 'backgrounds', 'background-1.jpg')).metadata()
  expect(width).toBe(3840)
  expect(exif).toBeUndefined()
})

test('a folder that does not exist is named in the error', async () => {
  const { out, config } = await setup()
  config.libraries[0].folder = 'Seasde prints'
  await expect(publish(config, PASSWORD, out)).rejects.toThrow('Seasde prints')
})

test('publishing again with the same password keeps visitors unlocked', async () => {
  const { out, config } = await setup()
  await publish(config, PASSWORD, out)
  const first = await unlock(out)
  await publish(config, PASSWORD, out)
  const second = await unlock(out)
  expect(second.index.salt).toBe(first.index.salt)
  expect(second.manifest.libraries[0].id).toBe(first.manifest.libraries[0].id)
  expect(await readdir(join(out, 'library'))).toHaveLength(5)
  await publish(config, 'green teapot', out)
  expect((await readIndex(out)).salt).not.toBe(first.index.salt)
  await expect(unlock(out)).rejects.toThrow()
  expect((await unlock(out, 'green teapot')).manifest.libraries).toHaveLength(1)
})

test('a photo that cannot be read stops publishing and leaves the last version alone', async () => {
  const { out, config, seaside } = await setup()
  await publish(config, PASSWORD, out)
  const before = await readdir(join(out, 'library'))
  await writeFile(seaside('broken.jpg'), 'not a photo')
  await expect(publish(config, PASSWORD, out)).rejects.toThrow('broken.jpg')
  expect(await readdir(join(out, 'library'))).toEqual(before)
})

test('an empty password is refused', async () => {
  const { out, config } = await setup()
  await expect(publish(config, '   ', out)).rejects.toThrow('password')
})
