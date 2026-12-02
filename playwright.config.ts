import { defineConfig } from '@playwright/test'

// Journey tests (docs/journeys/) against the production build, served by `vite preview`
// so the service worker and offline behaviour are real.
// E2E_PORT lets parallel runs (e.g. two pipeline builds) each serve their own build.
const PORT = Number(process.env.E2E_PORT ?? 4173)

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    // Never reuse a server when a port is given: it could be another run's build.
    reuseExistingServer: !process.env.CI && !process.env.E2E_PORT,
    timeout: 180_000,
  },
})
