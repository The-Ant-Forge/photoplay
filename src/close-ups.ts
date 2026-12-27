import type { Photo } from './sources/types.ts'

type Entry = { side: number; bitmap: ImageBitmap | null; done: Promise<void>; failed: boolean }

/**
 * Sharp copies of the open photo and the ones a swipe away, loaded early so a swipe never waits.
 * They are separate from the prints so large pictures never stay on the pile.
 */
export class CloseUps {
  readonly #prepare: (photo: Photo) => Promise<unknown>
  #entries = new Map<string, Entry>()
  #wanted: Photo[] = []
  #side = 0
  /** Goes up with each change of plan, so an older one stops. */
  #run = 0

  /** `prepare` loads a neighbour's smaller copy, needed to show it at all. */
  constructor(prepare: (photo: Photo) => Promise<unknown>) {
    this.#prepare = prepare
  }

  get(id: string): ImageBitmap | null {
    return this.#entries.get(id)?.bitmap ?? null
  }

  /** Sets the photos to keep, the open one first. Loading starts at the next `fit`. */
  want(photos: Photo[]): void {
    this.#wanted = photos
    this.#side = 0
    this.#run++
    const ids = new Set(photos.map((p) => p.id))
    for (const [id, entry] of this.#entries) if (!ids.has(id) || entry.failed) this.#drop(id)
  }

  /** Loads whatever is missing at this size, in pixels. Cheap to call on every frame. */
  fit(side: number): void {
    if (side <= this.#side) return
    this.#side = side
    void this.#load(++this.#run, side)
  }

  clear(): void {
    if (this.#wanted.length > 0) this.want([])
  }

  /** One at a time, so the neighbours never slow down the open photo. */
  async #load(run: number, side: number): Promise<void> {
    for (const [i, photo] of this.#wanted.entries()) {
      if (i > 0) await this.#prepare(photo).catch(() => {})
      if (run !== this.#run) return
      const known = this.#entries.get(photo.id)
      const entry = known && known.side >= side ? known : this.#start(photo, side)
      await entry.done
      if (run !== this.#run) return
    }
  }

  #start(photo: Photo, side: number): Entry {
    const entry: Entry = { side, bitmap: this.get(photo.id), done: Promise.resolve(), failed: false }
    this.#entries.set(photo.id, entry)
    entry.done = photo.load(side).then(
      (bitmap) => {
        if (this.#entries.get(photo.id) !== entry) return bitmap.close()
        entry.bitmap?.close()
        entry.bitmap = bitmap
      },
      () => void (entry.failed = true), // The copy from the pile stays on show.
    )
    return entry
  }

  #drop(id: string): void {
    this.#entries.get(id)?.bitmap?.close()
    this.#entries.delete(id)
  }
}
