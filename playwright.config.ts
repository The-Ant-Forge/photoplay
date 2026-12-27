import { defineConfig, devices } from '@playwright/test'

const size = { viewport: { width: 1280, height: 720 } }

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 8,
  timeout: 30_000,
  use: { baseURL: 'http://localhost:5199/photoplay/', trace: 'retain-on-failure' },
  webServer: {
    // A built copy, so tests can run while the development server is open.
    command: 'node e2e/library.ts && pnpm exec vite build --mode test --outDir node_modules/.e2e --emptyOutDir && node e2e/server.ts',
    url: 'http://localhost:5199/photoplay/',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...size } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], ...size } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], ...size } },
    { name: 'phone', use: devices['iPhone 15'], grep: /@touch/ },
  ],
})
