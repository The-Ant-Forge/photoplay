import { forget, recall, remember } from '../store.ts'
import { readTaken } from './dates.ts'
import { decode } from './decode.ts'
import { isPhotoName } from './names.ts'
import type { Photo, PhotoSource } from './types.ts'

const FOLDER_KEY = 'folder'
const READS_AT_ONCE = 16

export type Picked = { name: string; files: File[] }

// Not yet in TypeScript's own browser types.
type FolderHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>
  queryPermission(): Promise<PermissionState>
  requestPermission(): Promise<PermissionState>
}
type FolderWindow = { showDirectoryPicker?: (options: { id: string }) => Promise<FolderHandle> }

let opened = 0

/** The photos directly inside a folder. Files stay on the device and are read only when shown. */
export async function folderSource(files: File[], name: string): Promise<PhotoSource> {
  const visit = ++opened
  const wanted = files.filter((f) => isPhotoName(f.name) && (f.webkitRelativePath ?? '').split('/').length <= 2)
  const photos: Photo[] = []
  for (let i = 0; i < wanted.length; i += READS_AT_ONCE) {
    const batch = wanted.slice(i, i + READS_AT_ONCE).map(async (file, j) => ({
      id: `folder-${visit}/${i + j}`,
      name: file.name,
      taken: await readTaken(file),
      modified: file.lastModified,
      load: (maxSide: number) => decode(file, maxSide),
    }))
    photos.push(...(await Promise.all(batch)))
  }
  return { id: 'folder', name, photos, defaultBorder: 'even', failures: 'drop' }
}

/** Asks for a folder. Gives null if the person changes their mind. */
export async function pickFolder(): Promise<Picked | null> {
  const { showDirectoryPicker } = window as FolderWindow
  if (!showDirectoryPicker) return pickWithInput()
  let handle: FolderHandle
  try {
    handle = await showDirectoryPicker({ id: 'photos' })
  } catch (error) {
    if ((error as DOMException).name === 'AbortError') return null
    throw error
  }
  await remember(FOLDER_KEY, handle)
  return read(handle)
}

export type Remembered = { name: string; allowed: boolean; open(): Promise<Picked | null> }

/** The folder used last time, where the browser can keep it. `open` may ask for permission, so call it from a click unless `allowed`. */
export async function rememberedFolder(): Promise<Remembered | null> {
  const handle = await recall<FolderHandle>(FOLDER_KEY)
  if (!handle) return null
  return {
    name: handle.name,
    allowed: (await handle.queryPermission()) === 'granted',
    async open() {
      if ((await handle.requestPermission()) !== 'granted') return null
      try {
        return await read(handle)
      } catch {
        // The folder has been moved or deleted.
        await forget(FOLDER_KEY)
        return null
      }
    },
  }
}

async function read(handle: FolderHandle): Promise<Picked> {
  const files: File[] = []
  for await (const entry of handle.values()) {
    if (entry.kind === 'file' && isPhotoName(entry.name)) files.push(await (entry as FileSystemFileHandle).getFile())
  }
  return { name: handle.name, files }
}

function pickWithInput(): Promise<Picked | null> {
  const input = document.createElement('input')
  input.type = 'file'
  // Phones without a folder picker open their photo library instead.
  if (matchMedia('(pointer: coarse)').matches) {
    input.accept = 'image/*'
    input.multiple = true
  } else {
    input.webkitdirectory = true
  }
  return new Promise((resolve) => {
    input.oncancel = () => resolve(null)
    input.onchange = () => {
      const files = [...(input.files ?? [])]
      const folder = files[0]?.webkitRelativePath.split('/')[0]
      resolve({ name: folder || 'My photos', files })
    }
    input.click()
  })
}
