import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// Only the page's own files may be loaded or contacted, so photos from someone's own folder cannot be sent anywhere.
const POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "connect-src 'self' blob: data:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

const contentPolicy: Plugin = {
  name: 'content-policy',
  // Built pages only: the development server relies on things this forbids.
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' },
  ],
}

export default defineConfig(({ mode }) => ({
  // Relative addresses, so the page works from a GitHub Pages project folder.
  base: './',
  // One page only, so a missing file is reported as missing instead of returning the page.
  appType: 'mpa',
  // Browser tests use an invented library, never the real photos.
  publicDir: mode === 'test' && !process.env.VITEST ? 'node_modules/.e2e-public' : 'public',
  plugins: [contentPolicy],
  test: { include: ['tests/**/*.test.ts'] },
}))
