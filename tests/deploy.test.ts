import { mkdir, mkdtemp, readdir, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { expect, test } from 'vitest'
import { checkPrepared, prepareDeploy } from '../tools/deploy.ts'

async function site(localOnly: boolean): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dist-'))
  await mkdir(join(dir, 'library'))
  await mkdir(join(dir, 'backgrounds'))
  await writeFile(join(dir, 'index.html'), '<p>PhotoPlay</p>')
  await writeFile(join(dir, 'library', 'index.json'), '{}')
  await writeFile(join(dir, 'library', `${'ab'.repeat(16)}.bin`), 'scrambled')
  const index = [{ id: 'a', name: 'Trial wood', file: 'a.jpg', localOnly }]
  await writeFile(join(dir, 'backgrounds', 'index.json'), JSON.stringify(index))
  await sharp({ create: { width: 9, height: 9, channels: 3, background: 'red' } }).jpeg().toFile(join(dir, 'backgrounds', 'a.jpg'))
  return dir
}
const config = { photosDir: 'unused', libraries: [], backgrounds: [] }

test('a safe site is made ready for GitHub Pages', async () => {
  const dir = await site(false)
  await prepareDeploy(dir, config)
  expect(await readdir(dir)).toContain('.nojekyll')
})

test('backgrounds for this computer only are left out of the site', async () => {
  const dir = await site(false)
  const index = [
    { id: 'a', name: 'Table', file: 'a.jpg', localOnly: false },
    { id: 'b', name: 'Trial wood', file: 'b.jpg', localOnly: true },
  ]
  await writeFile(join(dir, 'backgrounds', 'index.json'), JSON.stringify(index))
  await writeFile(join(dir, 'backgrounds', 'b.jpg'), 'stock picture')
  await prepareDeploy(dir, config)
  expect(await readdir(join(dir, 'backgrounds'))).toEqual(['a.jpg', 'index.json'])
})

test('a site with problems is refused, saying why', async () => {
  const dir = await site(false)
  await writeFile(join(dir, 'library', 'notes.txt'), 'hi')
  await expect(prepareDeploy(dir, config)).rejects.toThrow('notes.txt')
  expect(await readdir(dir)).not.toContain('.nojekyll')
})

test('a site with only local backgrounds is refused', async () => {
  await expect(prepareDeploy(await site(true), config)).rejects.toThrow('No backgrounds')
})

test('a site without the locked photos is refused', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dist-'))
  await writeFile(join(dir, 'index.html'), '<p>PhotoPlay</p>')
  await expect(prepareDeploy(dir, config)).rejects.toThrow('pnpm library')
})

test('settings changed since the photos were locked are refused', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dist-'))
  const [settings, index] = [join(dir, 'config.json'), join(dir, 'index.json')]
  for (const path of [settings, index]) await writeFile(path, '{}')
  await utimes(settings, 1000, 1000)
  await utimes(index, 2000, 2000)
  await checkPrepared(settings, index)
  await utimes(settings, 3000, 3000)
  await expect(checkPrepared(settings, index)).rejects.toThrow('pnpm library')
})
