import { characterImg } from '../characters/image'
import type { CastEntry, CharacterImage } from '../content/characters'
import type { ContentBundle, Track } from '../content/schema'
import type { LearnerRepository, Progress } from '../learner/repository'
import { summariseSyllabus } from '../syllabus/summary'

export type ModuleContent = Pick<ContentBundle, 'tracks' | 'lessons'>
export type PictureCharacter = Pick<CastEntry, 'characterId'> & Partial<Pick<CastEntry, 'images'>>
export const modulePictureKey = (trackId: string) => `module-picture.${trackId}`

export interface ModulePicture {
  track: Pick<Track, 'id' | 'title'>
  done: number
  total: number
  unlocked: boolean
  newlyUnlocked?: boolean
  image?: CharacterImage
}

// Tracks with an authored cast use its first character. These two have no cast yet.
const MODULE_CHARACTERS: Readonly<Record<string, string>> = { grammatik: 'toni', wagner: 'nico' }

/** Pictures follow the same completion records and playable-lesson rules as the Syllabus. */
export function modulePictures(
  content: ModuleContent,
  progress: Iterable<Pick<Progress, 'id' | 'status'>>,
  cast: readonly PictureCharacter[] = [],
): ModulePicture[] {
  return summariseSyllabus(content, progress).tracks.filter((t) => t.total > 0).map(({ track, done, total }) => {
    const characterId = track.cast?.[0] ?? MODULE_CHARACTERS[track.id]
    const character = cast.find((c) => c.characterId === characterId) ?? cast[0]
    return { track, done, total, unlocked: done === total, image: character?.images?.poses.reward }
  })
}

/** Earned pictures are settings, so they survive content additions, reloads and progress export/import. */
export async function loadModulePictures(
  content: ModuleContent,
  progress: Iterable<Pick<Progress, 'id' | 'status'>>,
  cast: readonly PictureCharacter[] | undefined,
  repo: Pick<LearnerRepository, 'getSetting'> & Partial<Pick<LearnerRepository, 'setSetting'>>,
): Promise<ModulePicture[]> {
  return Promise.all(modulePictures(content, progress, cast).map(async (picture) => {
    const key = modulePictureKey(picture.track.id)
    const earned = await repo.getSetting(key)
    const newlyUnlocked = earned !== true && picture.unlocked
    if (newlyUnlocked) await repo.setSetting?.(key, true).catch(() => undefined)
    return { ...picture, unlocked: earned === true || picture.unlocked, newlyUnlocked }
  }))
}

/** Locked cards never request an image; earned pictures use the existing on-demand image cache. */
export function renderModulePictures(
  doc: Document,
  pictures: readonly ModulePicture[],
  { base = '', kind = 'gallery' }: { base?: string; kind?: 'gallery' | 'unlock' } = {},
): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const section = el('section', undefined, 'module-pictures')
  const title = el(kind === 'unlock' ? 'h3' : 'h2', kind === 'unlock' ? 'Picture unlocked' : 'Module pictures')
  title.id = kind === 'unlock' ? 'checkpoint-pictures-title' : 'progress-pictures-title'
  section.setAttribute('aria-labelledby', title.id)
  section.append(title)
  if (kind === 'gallery') section.append(el('p', 'Finish a module to unlock its picture. Your earned pictures stay here.'))
  const list = el('ul', undefined, 'module-picture-list')
  for (const picture of pictures) {
    const item = el('li', undefined, 'module-picture')
    item.dataset.module = picture.track.id
    item.dataset.unlocked = String(picture.unlocked)
    item.append(el(kind === 'unlock' ? 'h4' : 'h3', picture.track.title))
    const art = el('div', undefined, 'module-picture-art')
    if (picture.unlocked) {
      const fallback = () => art.replaceChildren(el('p', 'Picture unavailable right now. Your module is complete.'))
      if (picture.image) {
        const img = characterImg(picture.image, base, doc)
        img.addEventListener('error', fallback, { once: true })
        art.append(img)
      } else fallback()
      item.append(art, el('p', 'Unlocked', 'module-picture-status'))
    } else {
      art.append(el('p', 'Picture locked'))
      item.append(art, el('p', `${picture.done} of ${picture.total} lessons complete`, 'module-picture-status'))
    }
    list.append(item)
  }
  section.append(list)
  if (!pictures.length) section.append(el('p', 'Module pictures will appear as lessons become available.'))
  if (kind === 'unlock') {
    const link = el('a', 'View your pictures', 'checkpoint-action')
    link.href = '#/progress'
    section.append(link)
  }
  return section
}
