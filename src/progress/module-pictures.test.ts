// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { openLearnerRepository } from '../learner/idb'
import { loadModulePictures, modulePictureKey, modulePictures, renderModulePictures, type ModuleContent, type PictureCharacter } from './module-pictures'

const content: ModuleContent = {
  tracks: [
    { id: 'ankommen', title: 'Ankommen', lessonIds: ['a.one', 'a.two'], cast: ['karl'] },
    { id: 'grammatik', title: 'Grammatik', lessonIds: ['g.one'] },
    { id: 'empty', title: 'Coming later', lessonIds: [] },
  ],
  lessons: ['a.one', 'a.two', 'g.one'].map((id) => ({ id, title: id, type: 'vocab', itemIds: ['word'] })),
}
const cast: PictureCharacter[] = ['karl', 'toni'].map((characterId) => ({
  characterId,
  images: {
    avatar: { src: `characters/${characterId}-avatar.webp`, alt: characterId },
    poses: { reward: { src: `characters/${characterId}-reward.webp?v=test`, alt: `${characterId}, reward pose` } },
  },
}))
const completed = (id: string) => ({ id, status: 'completed' as const })

describe('module pictures', () => {
  it('unlocks only complete nonempty modules, using their cast or the grammar host', () => {
    const pictures = modulePictures(content, [completed('a.one'), completed('a.one'), completed('g.one')], cast)
    expect(pictures.map((p) => [p.track.id, p.done, p.total, p.unlocked])).toEqual([
      ['ankommen', 1, 2, false], ['grammatik', 1, 1, true],
    ])
    expect(pictures[0].image?.src).toContain('karl-reward')
    expect(pictures[1].image?.src).toContain('toni-reward')
    expect(modulePictures(content, [completed('a.one'), completed('a.two')], cast)[0].unlocked).toBe(true)
  })

  it('retains earned pictures after reopening, content additions, and exporting/importing progress', async () => {
    const factory = new IDBFactory()
    const repo = await openLearnerRepository({ name: 'pictures-original', factory })
    for (const id of ['a.one', 'a.two']) await repo.putProgress({ ...completed(id), completedAt: 10 })
    const first = await loadModulePictures(content, await repo.listProgress(), cast, repo)
    expect(first[0]).toMatchObject({ unlocked: true, newlyUnlocked: true })
    expect(await repo.getSetting(modulePictureKey('ankommen'))).toBe(true)
    const records = await repo.exportRecords()
    repo.close()

    const reopened = await openLearnerRepository({ name: 'pictures-original', factory })
    const expanded = { ...content, tracks: [{ ...content.tracks[0], lessonIds: ['a.one', 'a.two', 'g.one'] }] }
    expect((await loadModulePictures(expanded, await reopened.listProgress(), cast, reopened))[0])
      .toMatchObject({ done: 2, total: 3, unlocked: true, newlyUnlocked: false })
    const imported = await openLearnerRepository({ name: 'pictures-imported', factory })
    await imported.importRecords(records, 'replace')
    expect((await loadModulePictures(content, await imported.listProgress(), cast, imported))[0])
      .toMatchObject({ unlocked: true, newlyUnlocked: false })
    reopened.close()
    imported.close()
  })

  it('does not let an optional reward write failure prevent showing the completed module', async () => {
    const pictures = await loadModulePictures(content, [completed('g.one')], cast, {
      getSetting: async () => undefined,
      setSetting: async () => { throw new Error('storage full') },
    })
    expect(pictures[1]).toMatchObject({ unlocked: true, newlyUnlocked: true })
  })

  it('requests images only for unlocked modules and resolves paths against the app base', () => {
    const section = renderModulePictures(document, modulePictures(content, [completed('g.one')], cast), { base: '/probe/' })
    expect(section.getAttribute('aria-labelledby')).toBe('progress-pictures-title')
    expect(section.querySelectorAll('img')).toHaveLength(1)
    expect(section.querySelector('img')?.getAttribute('src')).toBe('/probe/characters/toni-reward.webp?v=test')
    expect(section.querySelector('[data-module="ankommen"]')?.textContent).toContain('0 of 2 lessons complete')
    expect(section.querySelector('[data-unlocked="false"] img')).toBeNull()
  })

  it('keeps the unlocked state and text when an image cannot load offline', () => {
    const section = renderModulePictures(document, modulePictures(content, [completed('g.one')], cast))
    section.querySelector('img')!.dispatchEvent(new Event('error'))
    const card = section.querySelector('[data-module="grammatik"]')!
    expect(card.getAttribute('data-unlocked')).toBe('true')
    expect(card.querySelector('img')).toBeNull()
    expect(card.textContent).toContain('Picture unavailable right now. Your module is complete.')
    expect(card.textContent).toContain('Unlocked')
  })

  it('offers the collection from the module-completion card, including with missing cast metadata', () => {
    const pictures = modulePictures(content, [completed('g.one')]).filter((p) => p.unlocked)
    const section = renderModulePictures(document, pictures, { kind: 'unlock' })
    expect(section.querySelector('h3')?.textContent).toBe('Picture unlocked')
    expect(section.querySelector('a')?.getAttribute('href')).toBe('#/progress')
    expect(section.textContent).toContain('Grammatik')
  })
})
