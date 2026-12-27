import type { Rng, Size } from './geometry.ts'
import { Sequence } from './order.ts'
import type { OrderBy } from './order.ts'
import type { NextPhoto } from './player.ts'
import type { Photo, PhotoSource } from './sources/types.ts'

type ShowDeps = {
  prepare(photo: Photo): Promise<Size>
  notify(text: string): void
  order(): { by: OrderBy; back: boolean }
  rng: Rng
}

/** After this many failed downloads in a row the connection is probably down, so wait before trying more. */
const FAILED_DOWNLOADS = 2

/** Supplies photos from the current library, stepping past any that cannot be read. */
export class Show {
  readonly #deps: ShowDeps
  #source: PhotoSource | null = null
  #sequence: Sequence | null = null
  #unreadable = new Set<string>()

  constructor(deps: ShowDeps) {
    this.#deps = deps
  }

  get source(): PhotoSource | null {
    return this.#source
  }

  /** Switches library. False if it has no photos, in which case the current one stays. */
  open(source: PhotoSource): boolean {
    if (source.photos.length === 0) {
      this.#deps.notify('No photos found in that folder')
      return false
    }
    this.#source = source
    this.#unreadable.clear()
    this.reorder()
    return true
  }

  /** Stops showing photos until another library is opened. */
  close(): void {
    this.#source = null
    this.#sequence = null
  }

  reorder(): void {
    if (!this.#source) return
    const { by, back } = this.#deps.order()
    const readable = this.#source.photos.filter((p) => !this.#unreadable.has(p.id))
    this.#sequence = new Sequence(readable, by, back, this.#deps.rng)
  }

  async next(): Promise<NextPhoto | null> {
    const sequence = this.#sequence
    return sequence && this.#firstReadable(sequence, () => sequence.next())
  }

  /** The photo after (1) or before (-1) this one, or null if there is no other. */
  async beside(id: string, step: 1 | -1): Promise<NextPhoto | null> {
    const sequence = this.#sequence
    if (!sequence) return null
    const others = sequence.around(id, step)
    const found = await this.#firstReadable(sequence, () => others.shift() ?? null)
    if (found) sequence.seen(found.photoId)
    return found
  }

  /** The next photo and the one before it, for loading early. */
  neighbours(id: string): Photo[] {
    const nearest = ([1, -1] as const).flatMap((step) => this.#sequence?.around(id, step).slice(0, 1) ?? [])
    return [...new Set(nearest)]
  }

  async #firstReadable(sequence: Sequence, pick: () => Photo | null): Promise<NextPhoto | null> {
    const source = this.#source
    if (!source) return null
    let failed = false
    let missed = 0
    for (let tries = sequence.length; tries > 0; tries--) {
      const photo = pick()
      if (!photo) break
      try {
        const natural = await this.#deps.prepare(photo)
        if (failed && source === this.#source) this.#report()
        return { photoId: photo.id, natural }
      } catch {
        if (source.failures === 'retry') {
          if (++missed < Math.min(FAILED_DOWNLOADS, source.photos.length)) continue
          if (source === this.#source) this.#deps.notify('The photos could not be reached. Check your connection, or reload the page.')
          return null
        }
        failed = true
        sequence.drop(photo.id)
        if (source === this.#source) this.#unreadable.add(photo.id)
      }
    }
    if (failed && source === this.#source) {
      if (sequence.length > 0) this.#report()
      else this.#deps.notify('None of the photos in that folder could be read')
    }
    return null
  }

  #report(): void {
    const n = this.#unreadable.size
    this.#deps.notify(n === 1 ? '1 photo could not be read' : `${n} photos could not be read`)
  }
}
