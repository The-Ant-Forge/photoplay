// Serves the built page the way GitHub Pages does: plain files, inside a project folder.
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

const ROOT = 'node_modules/.e2e'
const BASE = '/photoplay/'
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
}

createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url!, 'http://localhost').pathname)
  const file = normalize(path.slice(BASE.length) || 'index.html')
  try {
    if (!path.startsWith(BASE) || file.startsWith('..')) throw new Error('outside the site')
    const data = await readFile(join(ROOT, file))
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(data)
  } catch {
    response.writeHead(404).end()
  }
}).listen(5199, 'localhost')
