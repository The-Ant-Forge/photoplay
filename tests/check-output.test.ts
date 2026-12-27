import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { expect, test } from 'vitest'
import { checkOutput } from '../tools/check-output.ts'
import type { PublishConfig } from '../tools/publish.ts'

const picture = () => sharp({ create: { width: 20, height: 20, channels: 3, background: 'red' } })
const hex = 'ab'.repeat(16)

async function setup() {
  const photosDir = await mkdtemp(join(tmpdir(), 'photos-'))
  await mkdir(join(photosDir, 'Seaside prints'))
  await writeFile(join(photosDir, 'Seaside prints', 'harbour wall.jpg'), 'x')
  const config: PublishConfig = {
    photosDir,
    libraries: [{ folder: 'Seaside prints', name: 'Our seaside', border: 'none' }],
    backgrounds: [],
  }
  const dir = await mkdtemp(join(tmpdir(), 'dist-'))
  await mkdir(join(dir, 'library'))
  await mkdir(join(dir, 'backgrounds'))
  await writeFile(join(dir, 'index.html'), '<p>PhotoPlay</p>')
  await writeFile(join(dir, 'library', 'index.json'), '{}')
  await writeFile(join(dir, 'library', `${hex}.bin`), 'scrambled')
  const background = (localOnly = false) =>
    writeFile(join(dir, 'backgrounds', 'index.json'), JSON.stringify([{ id: 'a', name: 'A', file: 'a.jpg', localOnly }]))
  await background()
  await picture().jpeg().toFile(join(dir, 'backgrounds', 'a.jpg'))
  const check = (allowLocalOnly = false) => checkOutput(dir, config, { allowLocalOnly })
  return { dir, check, background }
}

test('clean output passes', async () => {
  expect(await (await setup()).check()).toEqual([])
})

test('any unexpected file beside the locked photos is reported', async () => {
  const { dir, check } = await setup()
  await writeFile(join(dir, 'library', 'notes.txt'), 'hi')
  expect(await check()).toEqual([expect.stringContaining('notes.txt')])
})

test.each(['jpeg', 'png', 'webp', 'avif'] as const)('a %s that was never locked is reported', async (format) => {
  const { dir, check } = await setup()
  await writeFile(join(dir, 'library', `${hex}.bin`), await picture().toFormat(format).toBuffer())
  expect(await check()).toEqual([expect.stringContaining('not locked')])
})

test.each(['Seaside prints', 'Our seaside', 'harbour wall.jpg', 'harbour wall'])('the private name "%s" is reported', async (name) => {
  const { dir, check } = await setup()
  await mkdir(join(dir, 'assets'))
  await writeFile(join(dir, 'assets', 'app.js'), `const a = "${name}"`)
  expect(await check()).toEqual([expect.stringContaining('contains private names')])
})

test('a photo copied in outside the library is reported', async () => {
  const { dir, check } = await setup()
  await picture().jpeg().toFile(join(dir, 'stray.jpg'))
  expect(await check()).toEqual([expect.stringContaining('stray.jpg')])
})

test('a background with camera details is reported', async () => {
  const { dir, check } = await setup()
  await picture().jpeg().withExif({ IFD0: { Make: 'Camera' } }).toFile(join(dir, 'backgrounds', 'a.jpg'))
  expect(await check()).toEqual([expect.stringContaining('a.jpg')])
})

test('backgrounds for this computer only are refused unless allowed', async () => {
  const { check, background } = await setup()
  await background(true)
  expect(await check()).toHaveLength(1)
  expect(await check(true)).toEqual([])
})

test('missing backgrounds are reported', async () => {
  const { dir, check } = await setup()
  await writeFile(join(dir, 'backgrounds', 'index.json'), '[]')
  expect((await check()).join()).toContain('No backgrounds')
})

test.each(['notes.docx', 'assets/letter.pdf', 'backgrounds/unlisted.jpg'])('the unexpected file %s is reported', async (name) => {
  const { dir, check } = await setup()
  await mkdir(join(dir, 'assets'))
  await writeFile(join(dir, name), await picture().jpeg().toBuffer())
  expect(await check()).toEqual([expect.stringContaining(name)])
})
