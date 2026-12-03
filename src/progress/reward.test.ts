// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import type { SpokenLine } from '../content/schema'
import type { MediaManifest, SceneEntry } from '../media/manifest'
import { resolveMedia, type ResolvedMedia } from '../media/media'
import { firstTimeRate, lessonMood, pickRewardLine, renderReward, sceneCharacters, stillMotion, type RewardStill } from './reward'

const scene = (id: string, characterIds: string[], mood: SceneEntry['mood'] = 'triumphant'): SceneEntry => ({
  id,
  family: 'scene',
  characterIds,
  mood,
  loop: false,
  frameCount: 72,
  fps: 24,
  width: 960,
  height: 540,
  src: `media/${id}.0000abcd.mp4`,
  poster: `media/${id}-poster.0000abcd.webp`,
  alt: `${id} alt`,
})
const manifest: MediaManifest = {
  fallbackScene: 'balcony',
  entries: [scene('balcony', ['frau-klose', 'herr-berger']), scene('stage-door', ['karl', 'maestra-vera']), scene('dinner', ['herr-berger', 'karl'], 'comedic')],
}
const entry = (id: string) => manifest.entries.find((e) => e.id === id)!

/** A resolver that answers each id with that scene (or `answers[id]`), recording releases. */
function resolver(answers: Record<string, string | null> = {}) {
  const released: string[] = []
  const resolve = vi.fn(async (id: string): Promise<ResolvedMedia | null> => {
    const answer = id in answers ? answers[id] : id
    if (answer === null) return null
    return { entry: entry(answer), src: `blob:${answer}`, poster: `/probe/${answer}-poster.webp`, release: () => released.push(answer) }
  })
  return { resolve, released }
}

const stills = new Map<string, RewardStill>([
  ['karl', { src: '/probe/characters/karl-reward.webp?v=1', alt: 'Karl, reward pose' }],
  ['herr-berger', { src: '/probe/characters/herr-berger-reward.webp?v=1', alt: 'Herr Berger, reward pose' }],
])

/** Mounts a reward card and waits until it holds an element matching `selector`. */
async function mount(opts: Parameters<typeof renderReward>[1], selector = 'video, img') {
  document.body.innerHTML = '<main></main>'
  const reward = renderReward(document, opts)
  document.querySelector('main')!.append(reward.element)
  await vi.waitFor(() => expect(reward.element.querySelector(selector)).not.toBeNull())
  return reward
}
const fire = (el: Element | null | undefined, type: string) => el!.dispatchEvent(new Event(type))

describe('lesson mood', () => {
  it('counts each card once, by its first answer', () => {
    expect(firstTimeRate([])).toBeNull()
    expect(
      firstTimeRate([
        { cardId: 'a', correct: false },
        { cardId: 'b', correct: true },
        { cardId: 'a', correct: true },
      ]),
    ).toBe(0.5)
  })

  it('is triumphant at 80% right first time or better, and comedic below', () => {
    const cards = (right: number, wrong: number) => [
      ...Array.from({ length: right }, (_, i) => ({ cardId: `r${i}`, correct: true })),
      ...Array.from({ length: wrong }, (_, i) => ({ cardId: `w${i}`, correct: false })),
      // Requeued cards answered right later don't lift the score.
      ...Array.from({ length: wrong }, (_, i) => ({ cardId: `w${i}`, correct: true })),
    ]
    expect(lessonMood(cards(4, 1))).toBe('triumphant')
    expect(lessonMood(cards(10, 0))).toBe('triumphant')
    expect(lessonMood(cards(3, 1))).toBe('comedic')
    expect(lessonMood(cards(0, 2))).toBe('comedic')
    expect(lessonMood([])).toBe('triumphant')
  })
})

describe('reward lines', () => {
  const line = (id: string, characterId?: string, reward = true): SpokenLine => ({ id, speaker: 'x', characterId, de: id, en: id, reward })
  const lines = [line('karl.1', 'karl'), line('karl.call', 'karl', false), line('vera.1', 'maestra-vera'), line('mira.1', 'mira')]

  it('picks an authored reward line by one of the scene’s characters', () => {
    expect(pickRewardLine(lines, ['karl', 'maestra-vera'], () => 0)?.id).toBe('karl.1')
    expect(pickRewardLine(lines, ['karl', 'maestra-vera'], () => 0.99)?.id).toBe('vera.1')
    expect(pickRewardLine(lines, ['ines'], () => 0)).toBeUndefined()
    expect(pickRewardLine([], ['karl'])).toBeUndefined()
  })

  it('knows each scene’s characters', () => {
    expect(sceneCharacters('stage-door', manifest)).toEqual(['karl', 'maestra-vera'])
    expect(sceneCharacters('missing', manifest)).toEqual([])
  })
})

describe('renderReward', () => {
  it('plays the scene muted, inline and once, with its poster showing at once', async () => {
    const { resolve } = resolver()
    const reward = await mount({ sceneId: 'stage-door', manifest, resolve, stills, reducedMotion: false })
    const video = reward.element.querySelector('video')!
    expect(reward.element.className).toBe('checkpoint-reward')
    expect(reward.element.dataset).toMatchObject({ reward: 'scene', scene: 'stage-door' })
    expect(video.getAttribute('src')).toBe('blob:stage-door')
    expect(video.getAttribute('poster')).toBe('/probe/stage-door-poster.webp')
    expect(video.hasAttribute('muted')).toBe(true)
    expect(video.hasAttribute('playsinline')).toBe(true)
    expect(video.loop).toBe(false)
    expect(video.getAttribute('aria-label')).toBe('stage-door alt')
    fire(video, 'loadeddata')
    await expect(reward.shown).resolves.toBe('scene')
    expect(resolve).toHaveBeenCalledOnce()
  })

  it('shows only the poster under reduced motion', async () => {
    const { resolve } = resolver()
    const reward = await mount({ sceneId: 'stage-door', manifest, resolve, stills, reducedMotion: true })
    expect(reward.element.querySelector('video')).toBeNull()
    const img = reward.element.querySelector('img')!
    expect(img.className).toBe('checkpoint-reward-poster')
    expect(img.getAttribute('src')).toBe('/probe/stage-door-poster.webp')
    expect(img.alt).toBe('stage-door alt')
    fire(img, 'load')
    await expect(reward.shown).resolves.toBe('scene')
  })

  it('reads prefers-reduced-motion by default', async () => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
    const reward = await mount({ sceneId: 'stage-door', manifest, resolve: resolver().resolve })
    expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
    expect(reward.element.querySelector('video')).toBeNull()
    matchMedia.mockRestore()
  })

  it('offline with the chosen scene uncached, plays the precached fallback scene', async () => {
    // Through the real resolver: offline, only the fallback scene and its poster are cached.
    const cached = new Set(['/probe/media/balcony.0000abcd.mp4', '/probe/media/balcony-poster.0000abcd.webp'])
    const caches = { open: vi.fn(), match: vi.fn(async (url: string) => (cached.has(String(url)) ? new Response('video') : undefined)) }
    const objectUrls = { create: vi.fn(() => 'blob:fallback'), revoke: vi.fn() }
    const env = { base: '/probe/', manifest, caches: caches as never, navigator: { onLine: false }, objectUrls }
    const reward = await mount({ sceneId: 'stage-door', manifest, resolve: (id) => resolveMedia(id, env), stills, reducedMotion: false })
    const video = reward.element.querySelector('video')!
    expect(reward.element.dataset.scene).toBe('balcony')
    expect(video.getAttribute('src')).toBe('blob:fallback')
    expect(video.getAttribute('poster')).toBe('/probe/media/balcony-poster.0000abcd.webp')
    fire(video, 'loadeddata')
    await expect(reward.shown).resolves.toBe('scene')
    reward.stop()
    expect(objectUrls.revoke).toHaveBeenCalledWith('blob:fallback')
  })

  it('falls back to the fallback scene when the chosen scene can’t play', async () => {
    const { resolve, released } = resolver()
    const reward = await mount({ sceneId: 'stage-door', manifest, resolve, stills, reducedMotion: false })
    fire(reward.element.querySelector('video'), 'error')
    await vi.waitFor(() => expect(reward.element.querySelector('video')?.getAttribute('src')).toBe('blob:balcony'))
    expect(released).toEqual(['stage-door'])
    fire(reward.element.querySelector('video'), 'loadeddata')
    await expect(reward.shown).resolves.toBe('scene')
  })

  it('when the fallback scene also fails, shows a character’s reward still with a CSS motion', async () => {
    const { resolve, released } = resolver({ 'stage-door': 'balcony' })
    const reward = await mount({ sceneId: 'stage-door', manifest, resolve, stills, reducedMotion: false })
    // Offline, the resolver answered the chosen scene with the fallback: it is tried once.
    expect(reward.element.dataset.scene).toBe('balcony')
    fire(reward.element.querySelector('video'), 'error')
    await vi.waitFor(() => expect(reward.element.querySelector('img')).not.toBeNull())
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(released).toEqual(['balcony'])
    const img = reward.element.querySelector('img')!
    // The chosen scene's characters come first: Karl's still.
    expect(img.getAttribute('src')).toBe('/probe/characters/karl-reward.webp?v=1')
    expect(img.alt).toBe('Karl, reward pose')
    expect(img.className).toBe(`checkpoint-reward-still reward-motion-${stillMotion('karl')}`)
    expect(reward.element.dataset).toMatchObject({ reward: 'still', character: 'karl' })
    fire(img, 'load')
    await expect(reward.shown).resolves.toBe('still')
  })

  it('shows a still when no scene resolves at all, and nothing (the checkpoint as before) when no image loads', async () => {
    const { resolve } = resolver({ 'stage-door': null, balcony: null })
    const reward = await mount({ sceneId: 'stage-door', manifest, resolve, stills, reducedMotion: true }, 'img')
    expect(reward.element.dataset.reward).toBe('still')
    // Each character's still is tried in turn: Karl's, then Herr Berger's.
    fire(reward.element.querySelector('img'), 'error')
    await vi.waitFor(() => expect(reward.element.dataset.character).toBe('herr-berger'))
    fire(reward.element.querySelector('img'), 'error')
    await expect(reward.shown).resolves.toBe('none')
    expect(reward.element.isConnected).toBe(false)
    expect(document.querySelector('main')!.children).toHaveLength(0)
  })

  it('removes the card when there is no scene and no still', async () => {
    document.body.innerHTML = '<main></main>'
    const reward = renderReward(document, { sceneId: 'stage-door', manifest, resolve: resolver({ 'stage-door': null, balcony: null }).resolve, reducedMotion: false })
    document.querySelector('main')!.append(reward.element)
    await expect(reward.shown).resolves.toBe('none')
    expect(reward.element.isConnected).toBe(false)
  })

  it('a resolver that throws counts as a scene that can’t play', async () => {
    const reward = await mount({ sceneId: 'stage-door', manifest, resolve: () => Promise.reject(new Error('x')), stills, reducedMotion: false }, 'img')
    expect(reward.element.dataset.reward).toBe('still')
  })

  it('a tap skips the reward: the scene jumps to its last frame and the spoken line stops', async () => {
    const onSkip = vi.fn()
    const reward = await mount({ sceneId: 'stage-door', manifest, resolve: resolver().resolve, stills, reducedMotion: false, onSkip })
    const video = reward.element.querySelector('video')!
    const pause = vi.spyOn(video, 'pause')
    Object.defineProperty(video, 'duration', { value: 3, configurable: true })
    reward.element.click()
    expect(pause).toHaveBeenCalled()
    expect(video.currentTime).toBe(3)
    expect(reward.element.dataset.state).toBe('skipped')
    expect(onSkip).toHaveBeenCalledOnce()
  })

  it('offline, tries each character’s still until one loads', async () => {
    const { resolve } = resolver({ 'stage-door': null, balcony: null })
    const reward = await mount({ sceneId: 'stage-door', manifest, resolve, stills, reducedMotion: false }, 'img')
    // Karl's still (the chosen scene's first character) isn't cached: it errors.
    const first = reward.element.querySelector('img')!
    expect(reward.element.dataset.character).toBe('karl')
    fire(first, 'error')
    // Herr Berger's (from the fallback scene) is tried next and loads.
    await vi.waitFor(() => expect(reward.element.dataset.character).toBe('herr-berger'))
    const second = reward.element.querySelector('img')!
    expect(second).not.toBe(first)
    expect(second.getAttribute('src')).toBe('/probe/characters/herr-berger-reward.webp?v=1')
    expect(second.className).toBe(`checkpoint-reward-still reward-motion-${stillMotion('herr-berger')}`)
    fire(second, 'load')
    await expect(reward.shown).resolves.toBe('still')
    expect(reward.element.isConnected).toBe(true)
  })

  it('a tap before the scene resolves stops it playing: it holds its last frame once loaded', async () => {
    let answer!: (m: ResolvedMedia | null) => void
    const resolve = vi.fn((id: string) =>
      id === 'stage-door'
        ? new Promise<ResolvedMedia | null>((r) => (answer = r))
        : Promise.resolve(null),
    )
    const onSkip = vi.fn()
    document.body.innerHTML = '<main></main>'
    const reward = renderReward(document, { sceneId: 'stage-door', manifest, resolve, stills, reducedMotion: false, onSkip })
    document.querySelector('main')!.append(reward.element)
    await vi.waitFor(() => expect(resolve).toHaveBeenCalled())
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play')
    reward.element.click()
    expect(reward.element.dataset.state).toBe('skipped')
    expect(onSkip).toHaveBeenCalledOnce()
    answer({ entry: entry('stage-door'), src: 'blob:stage-door', poster: '/probe/stage-door-poster.webp', release: () => undefined })
    await vi.waitFor(() => expect(reward.element.querySelector('video')).not.toBeNull())
    const video = reward.element.querySelector('video')!
    expect(play).not.toHaveBeenCalled()
    Object.defineProperty(video, 'duration', { value: 3, configurable: true })
    fire(video, 'loadedmetadata')
    expect(video.currentTime).toBe(3)
    fire(video, 'loadeddata')
    await expect(reward.shown).resolves.toBe('scene')
    play.mockRestore()
  })

  it('stop() ends playback and frees the scene', async () => {
    const { resolve, released } = resolver()
    const reward = await mount({ sceneId: 'stage-door', manifest, resolve, stills, reducedMotion: false })
    reward.stop()
    await reward.shown
    expect(released).toContain('stage-door')
  })

  it('gives every character a motion, from their sheet’s reward direction', () => {
    expect(stillMotion('herr-berger')).toBe('bounce')
    expect(stillMotion('maestra-vera')).toBe('lift')
    expect(stillMotion('frau-klose')).toBe('tilt')
    expect(stillMotion('someone-new')).toBe('nod')
  })
})
