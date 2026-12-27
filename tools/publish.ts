import { createHash, randomBytes } from 'node:crypto'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import type { BackgroundIndex } from '../src/backgrounds.ts'
import { decrypt, deriveKey, encrypt, ITERATIONS, normalisePassword } from '../src/crypto.ts'
import type { Border } from '../src/geometry.ts'
import { readTaken } from '../src/sources/dates.ts'
import { isPhotoName } from '../src/sources/names.ts'
import type { Manifest, PublicIndex } from '../src/sources/published.ts'
import { checkOutput } from './check-output.ts'
import { askHidden } from './prompt.ts'

export type PublishConfig = {
  photosDir: string
  libraries: { folder: string; name: string; border: Border['style'] }[]
  backgrounds: { file: string; name: string; localOnly?: boolean }[]
}

const PHOTO_SIDE = 2000
const BACKGROUND_SIDE = 3840
const QUALITY = 85
const SAFE_LENGTH = 12

/** Prepares everything in the config. The previous version is replaced only once all of the new one is ready. */
export async function publish(config: PublishConfig, password: string, outDir: string): Promise<{ libraries: number; photos: number }> {
  if (normalisePassword(password) === '') throw new Error('The password is empty')
  const work = await mkdtemp(join(tmpdir(), 'photoplay-publish-'))
  try {
    const { salt, key } = await keyFor(password, join(outDir, 'library'))
    const manifest: Manifest = { libraries: [] }
    for (const library of config.libraries) manifest.libraries.push(await lockLibrary(config.photosDir, library, key, work))
    const index: PublicIndex = {
      version: 1,
      salt: Buffer.from(salt).toString('base64'),
      iterations: ITERATIONS,
      manifest: await writeLocked(work, key, Buffer.from(JSON.stringify(manifest))),
    }
    await writeFile(join(work, 'index.json'), JSON.stringify(index))
    await publishBackgrounds(config, outDir)
    await replaceFolder(work, join(outDir, 'library'))
    return { libraries: manifest.libraries.length, photos: manifest.libraries.flatMap((l) => l.photos).length }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

export async function publishBackgrounds(config: PublishConfig, outDir: string): Promise<number> {
  const work = await mkdtemp(join(tmpdir(), 'photoplay-backgrounds-'))
  try {
    const index: BackgroundIndex = []
    for (const [i, { file, name, localOnly = false }] of config.backgrounds.entries()) {
      const picture = await prepare(join(config.photosDir, 'Backgrounds', file), BACKGROUND_SIDE)
      const output = `background-${i + 1}.jpg`
      await writeFile(join(work, output), picture)
      index.push({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, file: output, localOnly })
    }
    await writeFile(join(work, 'index.json'), JSON.stringify(index))
    await replaceFolder(work, join(outDir, 'backgrounds'))
    return index.length
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

async function lockLibrary(
  photosDir: string,
  { folder, name, border }: PublishConfig['libraries'][number],
  key: CryptoKey,
  work: string,
): Promise<Manifest['libraries'][number]> {
  const dir = join(photosDir, folder)
  const files = await readdir(dir).catch(() => {
    throw new Error(`There is no folder called "${folder}" in ${photosDir}`)
  })
  const names = files.filter(isPhotoName)
  if (names.length === 0) throw new Error(`There are no photos in "${folder}"`)
  const photos: Manifest['libraries'][number]['photos'] = []
  for (const file of names) {
    const path = join(dir, file)
    const locked = await writeLocked(work, key, await prepare(path, PHOTO_SIDE))
    const taken = await readTaken(new Blob([await readFile(path)]))
    photos.push({ file: locked, name: file, taken, modified: (await stat(path)).mtimeMs })
  }
  const id = createHash('sha256').update(folder).digest('hex').slice(0, 16)
  return { id, name, defaultBorder: border, photos }
}

/** Upright, shrunk, and without the location, camera or date details that photos carry. */
async function prepare(path: string, side: number): Promise<Buffer> {
  try {
    return await sharp(path)
      .rotate()
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: QUALITY })
      .toBuffer()
  } catch (error) {
    throw new Error(`Could not read ${path}: ${(error as Error).message}`)
  }
}

async function writeLocked(dir: string, key: CryptoKey, data: Buffer): Promise<string> {
  const file = `${randomBytes(16).toString('hex')}.bin`
  await writeFile(join(dir, file), await encrypt(key, new Uint8Array(data)))
  return file
}

/** Reuses the salt when the password has not changed, so family who have already unlocked it stay unlocked. */
async function keyFor(password: string, library: string): Promise<{ salt: Uint8Array<ArrayBuffer>; key: CryptoKey }> {
  try {
    const index: PublicIndex = JSON.parse(await readFile(join(library, 'index.json'), 'utf8'))
    if (index.iterations === ITERATIONS) {
      const salt = new Uint8Array(Buffer.from(index.salt, 'base64'))
      const key = await deriveKey(password, salt, ITERATIONS)
      await decrypt(key, new Uint8Array(await readFile(join(library, index.manifest))))
      return { salt, key }
    }
  } catch {
    // Nothing published yet, or a different password.
  }
  const salt = new Uint8Array(randomBytes(16))
  return { salt, key: await deriveKey(password, salt, ITERATIONS) }
}

async function replaceFolder(from: string, to: string): Promise<void> {
  await rm(to, { recursive: true, force: true, maxRetries: 5 })
  await mkdir(to, { recursive: true })
  await cp(from, to, { recursive: true })
}

/** Files that contain the password itself, ignoring capitals. */
async function filesContaining(password: string, dirs: string[]): Promise<string[]> {
  const found: string[] = []
  for (const dir of dirs) {
    for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
      if (entry.isDirectory() || entry.name.endsWith('.bin')) continue
      const path = join(entry.parentPath, entry.name)
      if ((await readFile(path, 'utf8')).toLowerCase().includes(normalisePassword(password))) found.push(path)
    }
  }
  return found
}

export async function loadConfig(): Promise<PublishConfig> {
  try {
    return JSON.parse(await readFile('publish.config.json', 'utf8'))
  } catch (error) {
    throw new Error(`Could not read publish.config.json. Copy publish.config.example.json to start. (${(error as Error).message})`)
  }
}

async function main(args: string[]): Promise<void> {
  const config = await loadConfig()
  if (args.length === 1 && args[0] === '--backgrounds') {
    console.log(`Prepared ${await publishBackgrounds(config, 'public')} backgrounds.`)
    return
  }
  // A password given here would be saved in the command history.
  if (args.length > 0) throw new Error('Run this without anything after it. It will ask for the password.')
  const password = await askHidden('Password for the family photos: ')
  if (normalisePassword(password).length < SAFE_LENGTH) {
    console.log(`That is under ${SAFE_LENGTH} characters. Anyone can download the locked files and keep guessing, so longer is safer.`)
  }
  if ((await askHidden('Type it again: ')) !== password) throw new Error('Those did not match. Nothing was changed.')
  const { libraries, photos } = await publish(config, password, 'public')
  const problems = await checkOutput('public', config, { allowLocalOnly: true })
  for (const path of await filesContaining(password, ['public', 'src'])) problems.push(`${path} contains the password`)
  if (problems.length > 0) throw new Error(`Do not publish this:\n  ${problems.join('\n  ')}`)
  console.log(`Locked ${photos} photos in ${libraries === 1 ? '1 library' : `${libraries} libraries`}. Nothing has been put online yet.`)
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error: Error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
