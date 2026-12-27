import type { Size } from './geometry.ts'
import type { Photo } from './sources/types.ts'

type Entry = { photo: Photo; bitmap: ImageBitmap; side: number; order: number }

const KEEP_RECENT = 4

/** The pictures needed for photos on the desk. Copies of the same photo share one picture. */
export class Prints {
  #entries = new Map<string, Entry>()
  #loading = new Set<string>()
  #preparing = new Map<string, { side: number; done: Promise<void> }>()
  #order = 0
  onChange: () => void = () => {}

  /** Loads a photo ready for the desk and reports its shape. */
  async prepare(photo: Photo, side: number): Promise<Size> {
    const known = this.#entries.get(photo.id)
    if (known && known.side >= side) known.order = this.#order++
    else await this.#fetch(photo, side)
    return this.size(photo.id)!
  }

  get(id: string): ImageBitmap | null {
    return this.#entries.get(id)?.bitmap ?? null
  }

  photo(id: string): Photo | null {
    return this.#entries.get(id)?.photo ?? null
  }

  size(id: string): Size | null {
    const bitmap = this.get(id)
    return bitmap && { w: bitmap.width, h: bitmap.height }
  }

  /** Loads a larger picture in the background if the current one would look soft. */
  sharpen(id: string, side: number): void {
    const entry = this.#entries.get(id)
    if (!entry || entry.side >= side || this.#loading.has(id)) return
    this.#loading.add(id)
    entry.photo
      .load(side)
      .then(
        (bitmap) => {
          if (!this.#entries.has(id)) return bitmap.close()
          this.#store(entry.photo, bitmap, side, entry.order)
          this.onChange()
        },
        // The softer picture stays in use; do not ask again for this size.
        () => (entry.side = side),
      )
      .finally(() => this.#loading.delete(id))
  }

  /** Frees pictures no longer on the desk, keeping the few most recent for photos about to be tossed. */
  prune(inUse: ReadonlySet<string>): void {
    for (const [id, entry] of this.#entries) {
      if (inUse.has(id) || entry.order >= this.#order - KEEP_RECENT) continue
      entry.bitmap.close()
      this.#entries.delete(id)
    }
  }

  /** Joins a load already under way, if it is large enough. */
  #fetch(photo: Photo, side: number): Promise<void> {
    const under = this.#preparing.get(photo.id)
    if (under && under.side >= side) return under.done
    const mine = {
      side,
      done: photo
        .load(side)
        .then((bitmap) => this.#store(photo, bitmap, side))
        .finally(() => this.#preparing.get(photo.id) === mine && this.#preparing.delete(photo.id)),
    }
    this.#preparing.set(photo.id, mine)
    return mine.done
  }

  #store(photo: Photo, bitmap: ImageBitmap, side: number, order = this.#order++): void {
    this.#entries.get(photo.id)?.bitmap.close()
    this.#entries.set(photo.id, { photo, bitmap, side, order })
  }
}
