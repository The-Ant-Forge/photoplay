import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'

/** Makes a folder of plain coloured JPEGs, 300 x 200, and returns its path. */
export async function makeFolder(count: number): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'photoplay-'))
  for (let i = 1; i <= count; i++) await writeFile(join(dir, `photo - ${i}.jpg`), await jpeg(300, 200, i * 40))
  return dir
}

export function jpeg(width: number, height: number, hue = 0, orientation?: number): Promise<Buffer> {
  const image = sharp({ create: { width, height, channels: 3, background: `hsl(${hue % 360}, 70%, 50%)` } }).jpeg()
  return (orientation ? image.withMetadata({ orientation }) : image).toBuffer()
}
