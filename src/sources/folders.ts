import { forget, recall, remember } from '../store.ts'
import { folderSource, isAllowed, read } from './folder.ts'
import type { FolderHandle, Picked } from './folder.ts'
import type { PhotoSource } from './types.ts'

/** A folder of the visitor's own. The handle is null where the browser cannot keep one, and the source null until it is opened. */
type Folder = { id: string; name: string; handle: FolderHandle | null; source: PhotoSource | null }
type Saved = Pick<Folder, 'id' | 'name' | 'handle'>

const LIST_KEY = 'folders'
/** Where the only folder was kept before there could be several. */
const OLD_KEY = 'folder'

/** The visitor's own folders. Only the list is remembered; the photos stay where they are. */
export class Folders {
  #folders: Folder[] = []

  get list(): readonly { id: string; name: string }[] {
    return this.#folders
  }

  /** Brings back the list from the last visit, without opening anything. */
  async load(): Promise<void> {
    const old = await recall<FolderHandle>(OLD_KEY)
    const saved = (await recall<Saved[]>(LIST_KEY)) ?? (old ? [{ id: 'folder', name: old.name, handle: old }] : [])
    this.#folders = saved.map((folder) => ({ ...folder, source: null }))
  }

  /** Reads a folder and lists it, unless it has no photos. A folder already listed is read again. */
  async add({ name, files, handle }: Picked): Promise<PhotoSource> {
    const known = await this.#find(handle)
    const unique = known?.name ?? this.#uniqueName(name)
    const source = await folderSource(files, unique, known?.id)
    if (source.photos.length === 0) return source
    if (known) known.source = source
    else this.#folders.push({ id: source.id, name: unique, handle, source })
    await this.#save()
    return source
  }

  /** Whether a folder can be opened without the browser asking first. */
  async isReady(id: string): Promise<boolean> {
    const folder = this.#folders.find((f) => f.id === id)
    return !!folder && (folder.source !== null || (folder.handle !== null && (await isAllowed(folder.handle))))
  }

  /** The browser may ask for permission, so call this from a click unless the folder `isReady`. Null if it cannot be opened. */
  async open(id: string): Promise<PhotoSource | null> {
    const folder = this.#folders.find((f) => f.id === id)
    if (!folder) return null
    if (folder.source) return folder.source
    try {
      if (!folder.handle || (await folder.handle.requestPermission()) !== 'granted') return null
      const source = await folderSource((await read(folder.handle)).files, folder.name, id)
      if (source.photos.length > 0) folder.source = source
      return source
    } catch {
      return null // Moved or deleted, or on a drive that is not plugged in.
    }
  }

  /** Takes a folder off the list. The folder itself is not touched. */
  async remove(id: string): Promise<void> {
    this.#folders = this.#folders.filter((f) => f.id !== id)
    await this.#save()
  }

  async #find(handle: FolderHandle | null): Promise<Folder | null> {
    if (!handle) return null
    for (const folder of this.#folders) if (folder.handle && (await folder.handle.isSameEntry(handle))) return folder
    return null
  }

  #uniqueName(name: string): string {
    const taken = new Set(this.#folders.map((f) => f.name))
    let unique = name
    for (let n = 2; taken.has(unique); n++) unique = `${name} ${n}`
    return unique
  }

  async #save(): Promise<void> {
    const saved: Saved[] = this.#folders.filter((f) => f.handle).map(({ id, name, handle }) => ({ id, name, handle }))
    await remember(LIST_KEY, saved)
    await forget(OLD_KEY)
  }
}
