import { readTaken } from './dates.ts'
import { decode } from './decode.ts'
import { isPhotoName } from './names.ts'
import type { Photo, PhotoSource } from './types.ts'

const READS_AT_ONCE = 16

/** The handle allows the folder to be opened again on a later visit. Only some browsers give one. */
export type Picked = { name: string; files: File[]; handle: FolderHandle | null }

// Not yet in TypeScript's own browser types.
export type FolderHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>
  queryPermission(): Promise<PermissionState>
  requestPermission(): Promise<PermissionState>
}
type FolderWindow = { showDirectoryPicker?: (options: { id: string }) => Promise<FolderHandle> }

let opened = 0

/** The photos directly inside a folder. Files stay on the device and are read only when shown. */
export async function folderSource(files: File[], name: string, id = `folder:${name}`): Promise<PhotoSource> {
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
  return { id, name, photos, defaultBorder: 'even', failures: 'drop' }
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
  return read(handle)
}

/** Whether the browser will let the page read this folder without asking. */
export async function isAllowed(handle: FolderHandle): Promise<boolean> {
  return (await handle.queryPermission()) === 'granted'
}

export async function read(handle: FolderHandle): Promise<Picked> {
  const files: File[] = []
  for await (const entry of handle.values()) {
    if (entry.kind === 'file' && isPhotoName(entry.name)) files.push(await (entry as FileSystemFileHandle).getFile())
  }
  return { name: handle.name, files, handle }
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
      resolve({ name: folder || 'My photos', files, handle: null })
    }
    input.click()
  })
}
