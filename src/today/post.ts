import { characterImageUrl } from '../characters/image'
import type { CastEntry } from '../content/characters'

/** A cast member as `content/cast.json` lists them; `images` may be missing in tests and older builds. */
export type PostCastMember = Pick<CastEntry, 'characterId' | 'name'> & { images?: CastEntry['images'] }

/** A character shown in a post's media square, in a pose. */
export interface PostFigure {
  characterId: string
  pose: string
  /** The cast entry, if the cast loaded. */
  member?: PostCastMember
}

/** The first letter of a character's name (or id), shown when no picture can be. */
const initial = (characterId: string, member?: PostCastMember) =>
  (member?.name ?? characterId).charAt(0).toLocaleUpperCase('de-DE')

function img(doc: Document, src: string, alt: string, className: string, onError: (img: HTMLImageElement) => void) {
  const image = doc.createElement('img')
  image.className = className
  image.alt = alt
  image.decoding = 'async'
  image.loading = 'lazy'
  image.addEventListener('error', () => onError(image), { once: true })
  image.src = src
  return image
}

function letter(doc: Document, characterId: string, member?: PostCastMember) {
  const span = doc.createElement('span')
  span.className = 'today-post-initial'
  span.setAttribute('aria-hidden', 'true')
  span.textContent = initial(characterId, member)
  return span
}

/**
 * A round avatar for a post's header (decorative: the handle next to it names the character). If
 * the image can't be loaded (e.g. offline and not cached yet), it becomes the name's initial on
 * the tinted circle, never a broken image.
 */
export function postAvatar(doc: Document, figure: Omit<PostFigure, 'pose'>, base: string | undefined): HTMLElement {
  const circle = doc.createElement('span')
  circle.className = 'today-post-avatar'
  circle.setAttribute('aria-hidden', 'true')
  const avatar = figure.member?.images?.avatar
  if (avatar && base !== undefined) {
    circle.append(img(doc, characterImageUrl(base, avatar.src), '', 'today-post-avatar-img', (i) => i.replaceWith(letter(doc, figure.characterId, figure.member))))
  } else circle.append(letter(doc, figure.characterId, figure.member))
  return circle
}

/**
 * A post's square media area: each figure's pose image on a plain tinted square. When a pose
 * image can't be loaded (e.g. offline and not cached yet), the character's avatar is shown on the
 * square instead, and if that can't be loaded either, their initial: never a broken image.
 */
export function postMedia(doc: Document, figures: readonly PostFigure[], base: string | undefined): HTMLElement {
  const square = doc.createElement('div')
  square.className = 'today-post-media'
  for (const figure of figures) {
    const { characterId, pose, member } = figure
    const slot = doc.createElement('div')
    slot.className = 'today-post-figure'
    slot.dataset.characterId = characterId
    const fallback = () => {
      const avatar = member?.images?.avatar
      if (avatar && base !== undefined) {
        return img(doc, characterImageUrl(base, avatar.src), avatar.alt, 'today-post-fallback', (i) =>
          i.replaceWith(letter(doc, characterId, member)),
        )
      }
      return letter(doc, characterId, member)
    }
    const image = member?.images?.poses[pose]
    slot.append(
      image && base !== undefined
        ? img(doc, characterImageUrl(base, image.src), image.alt, 'today-post-pose', (i) => i.replaceWith(fallback()))
        : fallback(),
    )
    square.append(slot)
  }
  return square
}
