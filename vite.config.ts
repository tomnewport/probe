import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'
import { contentValidation } from './src/content/vite-plugin'
import { contentOutput } from './src/content/output-plugin'
import { AUDIO_CACHE } from './src/offline/audio-packs'

// GitHub Pages serves project sites at /<repo>/. The deploy workflow sets BASE_PATH.
const base = process.env.BASE_PATH ?? '/'
const contentFile = fileURLToPath(new URL('./content/bundle.json', import.meta.url))

export default defineConfig({
  base,
  plugins: [
    // Fails the build if content/bundle.json doesn't match src/content/schema.ts.
    contentValidation(contentFile),
    // Emits content/bundle.json, content/packs.json (audio pack sizes) and the audio files.
    contentOutput(contentFile),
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
        // App shell and content (content/bundle.json, content/packs.json) are precached.
        // Audio is not: it is cached per pack when the learner downloads it in Settings.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,json}'],
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            // Serve downloaded audio from the pack cache; <audio> needs range request support.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.includes('/content/') && !url.pathname.endsWith('.json'),
            handler: 'CacheFirst',
            options: {
              cacheName: AUDIO_CACHE,
              rangeRequests: true,
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
        cleanupOutdatedCaches: true,
      },
      devOptions: { enabled: false },
    }),
  ],
})
