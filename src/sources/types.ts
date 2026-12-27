import type { Border } from '../geometry.ts'

export interface Photo {
  /** Unique across every library opened in this visit. */
  id: string
  name: string
  /** Milliseconds, or null if the photo does not say when it was taken. */
  taken: number | null
  modified: number
  /** Gives an upright picture no larger than `maxSide` pixels on its longer side. */
  load(maxSide: number): Promise<ImageBitmap>
}

export interface PhotoSource {
  id: string
  name: string
  photos: Photo[]
  defaultBorder: Border['style']
  /** Whether a photo that fails to load is left out, or tried again on its next turn. */
  failures: 'drop' | 'retry'
}
