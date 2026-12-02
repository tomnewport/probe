import type { CharacterImage } from '../content/characters'

/** Resolves an image path from `content/cast.json` against the app base (e.g. `/probe/`). */
export const characterImageUrl = (base: string, src: string) => `${base.replace(/\/?$/, '/')}${src}`

/**
 * An `<img>` for a character image that never holds anything up: it is returned at once, loads
 * lazily and asynchronously, and removes itself if the image is missing or can't be fetched
 * (e.g. offline and not yet cached), so the exercise or reward around it carries on with its
 * text and audio. The service worker caches it in `probe-images` the first time it loads.
 */
export function characterImg(image: CharacterImage, base: string, doc: Document = document): HTMLImageElement {
  const img = doc.createElement('img')
  img.className = 'character-img'
  img.alt = image.alt
  img.decoding = 'async'
  img.loading = 'lazy'
  img.addEventListener('error', () => img.remove(), { once: true })
  img.src = characterImageUrl(base, image.src)
  return img
}
