import type { Size } from '../geometry.ts'

/** Turns an image file into an upright picture, shrunk to fit `maxSide` but never enlarged. */
export async function decode(blob: Blob, maxSide: number): Promise<ImageBitmap> {
  return shrink(await open(blob), maxSide)
}

/** The same, along with the size the picture had before shrinking. */
export async function decodeWithSize(blob: Blob, maxSide: number): Promise<{ bitmap: ImageBitmap; natural: Size }> {
  const full = await open(blob)
  const natural = { w: full.width, h: full.height }
  return { bitmap: await shrink(full, maxSide), natural }
}

async function shrink(full: ImageBitmap, maxSide: number): Promise<ImageBitmap> {
  const scale = maxSide / Math.max(full.width, full.height)
  if (scale >= 1) return full
  try {
    return await createImageBitmap(full, {
      resizeWidth: Math.max(1, Math.round(full.width * scale)),
      resizeHeight: Math.max(1, Math.round(full.height * scale)),
      resizeQuality: 'high',
    })
  } finally {
    // A 20-megapixel picture takes 80 MB, so free it straight away.
    full.close()
  }
}

async function open(blob: Blob): Promise<ImageBitmap> {
  if (!(await isHeic(blob))) return createImageBitmap(blob, { imageOrientation: 'from-image' })
  try {
    // Safari opens these itself, which is much quicker.
    return await createImageBitmap(blob, { imageOrientation: 'from-image' })
  } catch {
    // The decoder is 3 MB, so it is fetched only when a HEIC photo needs it.
    const { heicTo } = await import('heic-to/csp')
    return heicTo({ blob, type: 'bitmap' })
  }
}

/** Checks the contents, because phones and apps often give these files the wrong ending. */
async function isHeic(blob: Blob): Promise<boolean> {
  const head = new TextDecoder('latin1').decode(await blob.slice(4, 12).arrayBuffer())
  return /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(head)
}
