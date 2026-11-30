import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'
import { contentValidation } from './src/content/vite-plugin'

// GitHub Pages serves project sites at /<repo>/. The deploy workflow sets BASE_PATH.
const base = process.env.BASE_PATH ?? '/'

export default defineConfig({
  base,
  plugins: [
    // Fails the build if content/bundle.json doesn't match src/content/schema.ts.
    contentValidation(fileURLToPath(new URL('./content/bundle.json', import.meta.url))),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      pwaAssets: { config: true, overrideManifestIcons: true },
      manifest: {
        id: base,
        name: 'Probe: German for Singers',
        short_name: 'Probe',
        description: 'Offline-first German practice for opera and theatre singers.',
        lang: 'en',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#ffffff',
        theme_color: '#1f2937',
      },
      workbox: {
        // App shell is precached. Audio/content packs get their own runtime caches later.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,json}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
      devOptions: { enabled: false },
    }),
  ],
})
