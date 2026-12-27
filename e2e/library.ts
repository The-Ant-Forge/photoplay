// Makes the invented library the browser tests use. Real photos are never part of a test.
import { mkdir, rm } from 'node:fs/promises'
import sharp from 'sharp'
import { publish } from '../tools/publish.ts'

const source = 'node_modules/.e2e-photos'
await rm(source, { recursive: true, force: true })
await mkdir(`${source}/Seaside prints`, { recursive: true })
for (let i = 1; i <= 3; i++) {
  const background = `hsl(${i * 90}, 70%, 50%)`
  await sharp({ create: { width: 300, height: 200, channels: 3, background } }).jpeg().toFile(`${source}/Seaside prints/harbour ${i}.jpg`)
}
const libraries = [{ folder: 'Seaside prints', name: 'Our seaside', border: 'none' as const }]
await publish({ photosDir: source, libraries, backgrounds: [] }, 'blue kettle', 'node_modules/.e2e-public')
