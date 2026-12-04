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

/** What a post card shows; see `fillPostCard`. */
export interface PostCard {
  /** The card kind, for its class and title id: `today-post-<kind>`, `today-<kind>-title`. */
  kind: string
  title: string
  /** Text after the title in the header's context line, e.g. the track: "Learn · Ankommen". */
  context?: string
  /** The handle in the header, e.g. `@mira`. */
  handle: string
  /** Who the header's avatar shows. */
  avatar: Omit<PostFigure, 'pose'>
  /** The media area (see `postMedia`), or null for none. */
  media: Node | null
  /** This card's part of today's goal is done. */
  done?: boolean
  caption: Node[]
  actions?: Node[]
}

/**
 * Fills `article` as a post card in Today's feed, labelled by its title. Inside it, a region with
 * the same name holds the header (avatar, handle, title and context, Done badge), the media, the
 * caption and the action row, so the card is a landmark as well as a feed item.
 */
export function fillPostCard(
  article: HTMLElement,
  base: string | undefined,
  { kind, title, context, handle, avatar, media, done, caption, actions = [] }: PostCard,
): HTMLElement {
  const doc = article.ownerDocument
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const titleId = `today-${kind}-title`
  article.className = `today-post today-post-${kind}`
  article.tabIndex = 0
  article.setAttribute('aria-labelledby', titleId)
  const body = el('section', undefined, 'today-post-body')
  body.setAttribute('aria-labelledby', titleId)

  const header = el('header', undefined, 'today-post-header')
  const who = el('div', undefined, 'today-post-who')
  const h2 = el('h2', title)
  h2.id = titleId
  const line = el('div', undefined, 'today-post-context')
  line.append(h2)
  if (context) line.append(el('span', ` · ${context}`))
  who.append(el('p', handle, 'today-post-handle'), line)
  header.append(postAvatar(doc, avatar, base), who)
  if (done) header.append(el('span', 'Done', 'today-badge'))
  body.append(header)

  if (media) body.append(media)
  const captionEl = el('div', undefined, 'today-post-caption')
  captionEl.append(...caption)
  body.append(captionEl)
  if (actions.length) {
    const row = el('div', undefined, 'today-post-actions')
    row.append(...actions)
    body.append(row)
  }
  article.replaceChildren(body)
  return article
}
