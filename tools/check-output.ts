import { readdir, readFile } from 'node:fs/promises'
import { extname, join, relative, sep } from 'node:path'
import sharp from 'sharp'
import type { BackgroundIndex } from '../src/backgrounds.ts'
import { isPhotoName } from '../src/sources/names.ts'
import type { PublishConfig } from './publish.ts'

const TEXT_FILES = ['.html', '.js', '.css', '.json', '.svg', '.txt', '.map', '.webmanifest']
const PAGE_FILE = /^(index\.html|\.nojekyll|assets\/[\w-]+\.(js|css))$/
const LOCKED_NAME = /^library\/(index\.json|[0-9a-f]{32}\.bin)$/
// Shorter names than this would match ordinary code.
const SHORTEST_STEM = 6

/** Looks for anything private in files about to be published. Returns the problems found. */
export async function checkOutput(dir: string, config: PublishConfig, opts: { allowLocalOnly: boolean }): Promise<string[]> {
  const problems: string[] = []
  const words = await privateWords(config)
  const backgrounds = await readBackgrounds(dir)
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  for (const entry of entries.filter((e) => !e.isDirectory())) {
    const path = join(entry.parentPath, entry.name)
    const name = relative(dir, path).split(sep).join('/')
    if (name.startsWith('library/')) {
      if (!LOCKED_NAME.test(name)) problems.push(`${name} should not be in the library folder`)
      else if (name.endsWith('.bin') && looksLikePicture(await readFile(path))) problems.push(`${name} is not locked`)
    } else if (name.startsWith('backgrounds/')) {
      if (name === 'backgrounds/index.json') {
        // Its text is checked below.
      } else if (!backgrounds.some((b) => name === `backgrounds/${b.file}`)) {
        problems.push(`${name} is not one of the prepared backgrounds`)
      } else {
        const details = await sharp(path).metadata()
        if (details.exif || details.xmp || details.iptc) problems.push(`${name} still has camera details`)
      }
    } else if (!PAGE_FILE.test(name)) {
      problems.push(`${name} is not part of the page`)
    }
    if (TEXT_FILES.includes(extname(name).toLowerCase())) {
      const text = await readFile(path, 'utf8')
      const found = words.filter((word) => text.includes(word))
      if (found.length > 0) problems.push(`${name} contains private names: ${found.join(', ')}`)
    }
  }
  problems.push(...checkBackgrounds(backgrounds, opts.allowLocalOnly))
  return problems
}

async function readBackgrounds(dir: string): Promise<BackgroundIndex> {
  try {
    return JSON.parse(await readFile(join(dir, 'backgrounds', 'index.json'), 'utf8'))
  } catch {
    // Reported as having none.
    return []
  }
}

function checkBackgrounds(index: BackgroundIndex, allowLocalOnly: boolean): string[] {
  if (index.length === 0) return ['No backgrounds are ready to publish']
  if (allowLocalOnly) return []
  return index.filter((b) => b.localOnly).map((b) => `The background "${b.name}" is for this computer only`)
}

async function privateWords(config: PublishConfig): Promise<string[]> {
  const words = new Set<string>()
  for (const { folder, name } of config.libraries) {
    words.add(folder).add(name)
    for (const file of await readdir(join(config.photosDir, folder))) {
      if (!isPhotoName(file)) continue
      words.add(file)
      const stem = file.slice(0, -extname(file).length)
      if (stem.length >= SHORTEST_STEM) words.add(stem)
    }
  }
  return [...words]
}

function looksLikePicture(data: Buffer): boolean {
  const start = data.subarray(0, 12).toString('latin1')
  return start.startsWith('\xff\xd8\xff') || start.startsWith('\x89PNG') || start.startsWith('RIFF') || start.slice(4, 8) === 'ftyp'
}
