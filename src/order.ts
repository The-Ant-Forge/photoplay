import type { Rng } from './geometry.ts'
import type { Photo } from './sources/types.ts'

export type OrderBy = 'name' | 'taken' | 'modified' | 'random'

// Numeric, so "2" comes before "10".
const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Walks through the photos in the chosen order, over and over. */
export class Sequence {
  #photos: Photo[]
  #round: Photo[] = []
  #position = 0
  #last: Photo | null = null
  readonly #random: boolean
  readonly #rng: Rng

  constructor(photos: Photo[], by: OrderBy, back: boolean, rng: Rng) {
    this.#photos = by === 'random' ? [...photos] : photos.toSorted(compare(by))
    if (back && by !== 'random') this.#photos.reverse()
    this.#random = by === 'random'
    this.#rng = rng
  }

  get length(): number {
    return this.#photos.length
  }

  /** Null only when there are no photos left. */
  next(): Photo | null {
    if (this.#photos.length === 0) return null
    if (this.#position >= this.#round.length) this.#startRound()
    this.#last = this.#round[this.#position++]
    return this.#last
  }

  /** Leaves a photo out from now on. */
  drop(id: string): void {
    const index = this.#round.findIndex((p) => p.id === id)
    if (index >= 0 && index < this.#position) this.#position--
    this.#photos = this.#photos.filter((p) => p.id !== id)
    this.#round = this.#round.filter((p) => p.id !== id)
  }

  /** The other photos, nearest first, walking onwards (1) or back (-1) from this one and round at the ends. */
  around(id: string, step: 1 | -1): Photo[] {
    if (this.#round.length === 0) this.#startRound()
    const at = this.#round.findIndex((p) => p.id === id)
    const n = this.#round.length
    return this.#round.map((_, i) => this.#round[(at + step * (i + 1) + n * 2) % n]).filter((p) => p.id !== id)
  }

  /** Notes that a photo has just been looked at, so if it was next in line it is not repeated. */
  seen(id: string): void {
    if (this.#round[this.#position]?.id === id) this.#last = this.#round[this.#position++]
  }

  #startRound(): void {
    this.#round = this.#random ? this.#shuffled() : [...this.#photos]
    this.#position = 0
  }

  #shuffled(): Photo[] {
    const deck = [...this.#photos]
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(this.#rng() * (i + 1))
      ;[deck[i], deck[j]] = [deck[j], deck[i]]
    }
    // Do not start a round with the photo that ended the last one.
    if (deck.length > 1 && deck[0] === this.#last) {
      const j = 1 + Math.floor(this.#rng() * (deck.length - 1))
      ;[deck[0], deck[j]] = [deck[j], deck[0]]
    }
    return deck
  }
}

function compare(by: OrderBy): (a: Photo, b: Photo) => number {
  const byName = (a: Photo, b: Photo) => names.compare(a.name, b.name)
  if (by === 'name') return byName
  const date = (p: Photo) => (by === 'taken' ? (p.taken ?? p.modified) : p.modified)
  return (a, b) => date(a) - date(b) || byName(a, b)
}
