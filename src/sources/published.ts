import { decrypt, deriveKey } from '../crypto.ts'
import { download, downloadList, MissingError } from '../download.ts'
import type { Border } from '../geometry.ts'
import { forget, recall, remember } from '../store.ts'
import { decode } from './decode.ts'
import type { PhotoSource } from './types.ts'

/** `library/index.json`, the only published file that can be read without the password. */
export type PublicIndex = { version: 1; salt: string; iterations: number; manifest: string }

/** The list of photos, itself locked. */
export type Manifest = {
  libraries: {
    id: string
    name: string
    defaultBorder: Border['style']
    photos: { file: string; name: string; taken: number | null; modified: number }[]
  }[]
}

const FOLDER = 'library/'
const KEY_PREFIX = 'library-key-'

/** Null if nothing has been published. Throws if it cannot be reached. */
export async function fetchIndex(): Promise<PublicIndex | null> {
  try {
    return await downloadList<PublicIndex>(`${FOLDER}index.json`)
  } catch (error) {
    if (error instanceof MissingError) return null
    throw error
  }
}

/** The libraries, if this device was unlocked before. Keys are kept by salt, so a new password means unlocking again. */
export async function reopen(index: PublicIndex): Promise<PhotoSource[] | null> {
  const key = await recall<CryptoKey>(KEY_PREFIX + index.salt)
  return key && openManifest(key, await lockedFile(index.manifest))
}

/** Null if the password is wrong. Throws if the photos cannot be reached. */
export async function unlock(index: PublicIndex, password: string): Promise<PhotoSource[] | null> {
  const salt = Uint8Array.from(atob(index.salt), (c) => c.charCodeAt(0))
  const [locked, key] = await Promise.all([lockedFile(index.manifest), deriveKey(password, salt, index.iterations)])
  const sources = await openManifest(key, locked)
  if (sources) await remember(KEY_PREFIX + index.salt, key)
  return sources
}

export async function forgetKey(index: PublicIndex): Promise<void> {
  await forget(KEY_PREFIX + index.salt)
}

async function openManifest(key: CryptoKey, locked: Uint8Array<ArrayBuffer>): Promise<PhotoSource[] | null> {
  const opened = await decrypt(key, locked).catch(() => null)
  if (!opened) return null
  const manifest: Manifest = JSON.parse(new TextDecoder().decode(opened))
  return manifest.libraries.map(({ id, name, defaultBorder, photos }) => ({
    id,
    name,
    defaultBorder,
    failures: 'retry',
    photos: photos.map(({ file, ...photo }) => ({
      ...photo,
      id: `${id}/${file}`,
      load: async (maxSide: number) => decode(new Blob([await decrypt(key, await lockedFile(file))]), maxSide),
    })),
  }))
}

async function lockedFile(file: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await (await download(FOLDER + file)).arrayBuffer())
}
