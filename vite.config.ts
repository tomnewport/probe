import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'
import { contentValidation } from './src/content/vite-plugin'
import { contentOutput } from './src/content/output-plugin'
import { AUDIO_CACHE } from './src/offline/audio-packs'
import { CHARACTER_IMAGE_DIR, IMAGE_CACHE } from './src/content/characters'
import { videoFeedOutput } from './src/video-feed/output-plugin'
import { FEED_VIDEO_CACHE } from './src/video-feed/cache'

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
    videoFeedOutput(fileURLToPath(new URL('.', import.meta.url))),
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
        background_color: '#fbf8f4',
        theme_color: '#6e1f2e',
      },
      workbox: {
        // App shell and content (content/bundle.json, content/packs.json) are precached.
        // Audio is not: it is cached per pack when the learner downloads it in Settings.
        // Character images (public/characters/) are not either: each is cached when first shown.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,json}'],
        globIgnores: ['**/node_modules/**', `${CHARACTER_IMAGE_DIR}/**`, 'feed-videos/**', 'feed-posters/**'],
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && (
              (url.pathname.includes('/feed-videos/') && url.pathname.endsWith('.mp4')) ||
              (url.pathname.includes('/feed-posters/') && url.pathname.endsWith('.webp'))
            ),
            handler: 'CacheFirst',
            options: {
              cacheName: FEED_VIDEO_CACHE,
              rangeRequests: true,
              cacheableResponse: { statuses: [200] },
            },
          },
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
          {
            // Character images: cache first, stored the first time each one is shown. Their URLs in
            // content/cast.json carry a content hash (?v=), so a regenerated image is fetched
            // afresh while every cached copy keeps working offline (no expiry).
            // Workbox matches a RegExp on same-origin URLs only, unless it matches from the start.
            urlPattern: new RegExp(`/${CHARACTER_IMAGE_DIR}/[^/?#]+\\.webp(\\?v=[0-9a-f]+)?$`),
            handler: 'CacheFirst',
            options: {
              cacheName: IMAGE_CACHE,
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
