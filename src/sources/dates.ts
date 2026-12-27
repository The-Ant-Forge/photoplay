import exifr from 'exifr'

// Dates sit near the start of the file, so there is no need to read all of a large photo.
const HEAD_BYTES = 256 * 1024

/** When the photo was taken, by the camera's clock, or null if it does not say. */
export async function readTaken(blob: Blob): Promise<number | null> {
  const text = await readText(blob.slice(0, HEAD_BYTES))
  const parts = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(text ?? '')?.slice(1).map(Number)
  if (!parts) return null
  const [year, month, day, hour, minute, second] = parts
  const date = new Date(year, month - 1, day, hour, minute, second)
  // Dates such as month 13 roll over instead of failing, so check that nothing moved.
  return year > 0 && date.getMonth() === month - 1 && date.getDate() === day ? date.getTime() : null
}

async function readText(blob: Blob): Promise<string | null> {
  try {
    const found = await exifr.parse(await blob.arrayBuffer(), { pick: ['DateTimeOriginal'], reviveValues: false })
    return typeof found?.DateTimeOriginal === 'string' ? found.DateTimeOriginal : null
  } catch {
    return null
  }
}
