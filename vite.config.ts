import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { contentValidation } from './src/content/vite-plugin'
import { contentOutput } from './src/content/output-plugin'
import { AUDIO_CACHE } from './src/offline/audio-packs'
import { CHARACTER_IMAGE_DIR, IMAGE_CACHE } from './src/content/characters'
import { videoFeedOutput } from './src/video-feed/output-plugin'
import { FEED_VIDEO_CACHE } from './src/video-feed/cache'
import { MEDIA_CACHE, MEDIA_CACHE_ENTRIES, MEDIA_DIR } from './src/media/manifest'
import { fallbackSceneFiles, mediaValidation, readMediaManifest } from './src/media/vite-plugin'

// GitHub Pages serves project sites at /<repo>/. The deploy workflow sets BASE_PATH.
const base = process.env.BASE_PATH ?? '/'
const root = fileURLToPath(new URL('.', import.meta.url))
// The app version shown in feedback reports (#85): package version, plus the commit on CI.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }
const sha = process.env.GITHUB_SHA?.slice(0, 7)
const appVersion = sha ? `${pkg.version}+${sha}` : pkg.version
const contentFile = fileURLToPath(new URL('./content/bundle.json', import.meta.url))

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [
    // Fails the build if content/bundle.json doesn't match src/content/schema.ts.
    contentValidation(contentFile),
    // Emits content/bundle.json, content/packs.json (audio pack sizes) and the audio files.
    contentOutput(contentFile),
    videoFeedOutput(root),
    // Fails the build if the animation selection, its metadata, the cast and public/media/ disagree.
    mediaValidation(root),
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
        // Reactions and scenes (public/media/) are fetched on demand too, except the fallback
        // scene and its poster, which are precached so the checkpoint has a scene offline.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,json}'],
        globIgnores: ['**/node_modules/**', `${CHARACTER_IMAGE_DIR}/**`, 'feed-videos/**', 'feed-posters/**', `${MEDIA_DIR}/**`],
        // Their filenames carry a content hash, so they need no revision.
        additionalManifestEntries: fallbackSceneFiles(readMediaManifest(root)).map((url) => ({ url, revision: null })),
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
          {
            // Reactions (WebP sprite sheets) and scenes (MP4), prefetched when a lesson starts.
            // Content-hashed names, so a cached copy is never stale. Range requests let Safari play
            // a cached video; only full 200 responses are stored.
            urlPattern: new RegExp(`/${MEDIA_DIR}/[^/?#]+\\.(webp|mp4)$`),
            handler: 'CacheFirst',
            options: {
              cacheName: MEDIA_CACHE,
              rangeRequests: true,
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: MEDIA_CACHE_ENTRIES },
            },
          },
        ],
        cleanupOutdatedCaches: true,
      },
      devOptions: { enabled: false },
    }),
  ],
})
