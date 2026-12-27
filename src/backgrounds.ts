import { download, downloadList } from './download.ts'
import type { Size } from './geometry.ts'
import { decodeWithSize } from './sources/decode.ts'
import { recall, remember } from './store.ts'

/** `public/backgrounds/index.json`. Backgrounds marked local are never published. */
export type BackgroundIndex = { id: string; name: string; file: string; localOnly: boolean }[]

export const OWN_BACKGROUND = 'own'
const OWN_KEY = 'own-background'
const FOLDER = 'backgrounds/'

export type Backdrop = { bitmap: ImageBitmap; natural: Size }

export async function listBackgrounds(): Promise<BackgroundIndex> {
  try {
    return await downloadList<BackgroundIndex>(`${FOLDER}index.json`)
  } catch {
    return []
  }
}

/** Throws if the picture cannot be opened. */
export async function openBackground(id: string, index: BackgroundIndex): Promise<Backdrop | null> {
  if (id === OWN_BACKGROUND) {
    const own = await ownBackground()
    return own && decodeWithSize(own, maxSide())
  }
  const entry = index.find((b) => b.id === id)
  if (!entry) return null
  return decodeWithSize(await download(FOLDER + entry.file), maxSide())
}

/** Keeps large pictures sharp at actual size, within what a phone's memory allows. */
function maxSide(): number {
  return matchMedia('(pointer: coarse)').matches ? 3840 : 6000
}

export async function ownBackground(): Promise<Blob | null> {
  const saved = await recall<{ type: string; bytes: ArrayBuffer }>(OWN_KEY)
  return saved && new Blob([saved.bytes], { type: saved.type })
}

/** Keeps a copy in the browser, so it is there next time even if the file moves. */
export async function saveOwnBackground(file: File): Promise<void> {
  // Private windows in Safari cannot store files, only plain bytes.
  await remember(OWN_KEY, { type: file.type, bytes: await file.arrayBuffer() })
}
