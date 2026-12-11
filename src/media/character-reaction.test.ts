// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  REACTION_END,
  REACTION_HEIGHT,
  createReactionHost,
  APPEAR_CHANCE,
  reactionFor,
  renderCharacterReaction,
  speedReactionHost,
} from './character-reaction'
import type { ReactionEntry } from './manifest'
import { mediaManifest, type ResolvedMedia } from './media'

const HOST = 'frau-klose'
const entry = (intent: ReactionEntry['intent']) => reactionFor(mediaManifest, HOST, intent)!
const resolved = (id: string): ResolvedMedia => {
  const e = mediaManifest.entries.find((x) => x.id === id)!
  return { entry: e, src: `/probe/${e.src}`, poster: `/probe/${e.poster}`, release: () => undefined }
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe('renderCharacterReaction (#117)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('plays the sprite sheet once with CSS steps(), 96 px tall and hidden from screen readers', () => {
    const r = renderCharacterReaction(document, { entry: entry('approval'), src: 'sheet.webp', poster: 'poster.webp', reducedMotion: false })
    expect(REACTION_HEIGHT).toBe(96)
    expect(r.element.getAttribute('aria-hidden')).toBe('true')
    expect(r.element.style.height).toBe('96px')
    expect(r.element.dataset).toMatchObject({ intent: 'approval', character: HOST, loop: 'false' })
    const rows = r.element.querySelector<HTMLElement>('.character-reaction-rows')!
    const sheet = r.element.querySelector<HTMLImageElement>('.character-reaction-sheet')!
    expect(sheet.getAttribute('src')).toBe('sheet.webp')
    expect(sheet.alt).toBe('')
    // 12 frames at 12 fps in a 4×3 grid: rows step down over 1 s, columns step across each row.
    expect(rows.style.animation).toMatch(/character-reaction-rows 1s steps\(3\) 1/)
    expect(sheet.style.animation).toMatch(/character-reaction-columns 0\.333+s steps\(4\) 3/)
    expect(r.element.querySelector('.character-reaction-poster')).toBeNull()
  })

  it('fires the end event once when the clip ends, or a little after its length if animationend never comes', () => {
    const ended = vi.fn()
    const r = renderCharacterReaction(document, { entry: entry('approval'), src: 's', poster: 'p', reducedMotion: false })
    r.element.addEventListener(REACTION_END, ended)
    const rows = r.element.querySelector<HTMLElement>('.character-reaction-rows')!
    // A column animation ending (it bubbles) is not the end of the clip.
    r.element.querySelector('img')!.dispatchEvent(new Event('animationend', { bubbles: true }))
    expect(ended).not.toHaveBeenCalled()
    rows.dispatchEvent(new Event('animationend', { bubbles: true }))
    expect(ended).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(5000)
    expect(ended).toHaveBeenCalledOnce()

    const late = vi.fn()
    const r2 = renderCharacterReaction(document, { entry: entry('approval'), src: 's', poster: 'p', reducedMotion: false })
    r2.element.addEventListener(REACTION_END, late)
    vi.advanceTimersByTime(1000)
    expect(late).not.toHaveBeenCalled()
    vi.advanceTimersByTime(300)
    expect(late).toHaveBeenCalledOnce()
  })

  it('loops teaching and time ticking without ending', () => {
    const ended = vi.fn()
    const r = renderCharacterReaction(document, { entry: entry('time_ticking'), src: 's', poster: 'p', reducedMotion: false })
    r.element.addEventListener(REACTION_END, ended)
    expect(r.element.dataset.loop).toBe('true')
    expect(r.element.querySelector<HTMLElement>('.character-reaction-rows')!.style.animation).toMatch(/infinite/)
    expect(r.element.querySelector<HTMLElement>('.character-reaction-sheet')!.style.animation).toMatch(/infinite/)
    vi.advanceTimersByTime(10_000)
    expect(ended).not.toHaveBeenCalled()
  })

  it('shows the poster frame, without animation, under prefers-reduced-motion', () => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
    const ended = vi.fn()
    const r = renderCharacterReaction(document, { entry: entry('approval'), src: 's', poster: 'poster.webp' })
    r.element.addEventListener(REACTION_END, ended)
    expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
    expect(r.element.dataset.motion).toBe('reduced')
    expect(r.element.querySelector<HTMLImageElement>('.character-reaction-poster')?.getAttribute('src')).toBe('poster.webp')
    expect(r.element.querySelector('.character-reaction-rows')).toBeNull()
    // Held for the clip's length, then it ends like the animated one.
    vi.advanceTimersByTime(1000)
    expect(ended).toHaveBeenCalledOnce()
    matchMedia.mockRestore()

    // Without a poster (offline and not cached), the sheet's first frame, still.
    const still = renderCharacterReaction(document, { entry: entry('teaching'), src: 'sheet.webp', poster: null, reducedMotion: true })
    expect(still.element.querySelector<HTMLElement>('.character-reaction-rows')?.style.animation).toBe('')
    expect(still.element.querySelector<HTMLImageElement>('.character-reaction-sheet')?.getAttribute('src')).toBe('sheet.webp')
  })

  it('ends at once when the image can’t load', () => {
    const ended = vi.fn()
    const r = renderCharacterReaction(document, { entry: entry('approval'), src: 's', poster: 'p', reducedMotion: false })
    r.element.addEventListener(REACTION_END, ended)
    r.element.querySelector('img')!.dispatchEvent(new Event('error'))
    expect(ended).toHaveBeenCalledOnce()
  })
})

describe('createReactionHost (#117)', () => {
  const setup = (overrides: Partial<Parameters<typeof createReactionHost>[1]> = {}) => {
    const resolve = vi.fn(async (id: string) => resolved(id))
    const host = createReactionHost(document, { hostId: HOST, resolve, reducedMotion: false, random: () => 0, ...overrides })
    document.body.replaceChildren(host.slot)
    const shown = () => host.slot.querySelector<HTMLElement>('.character-reaction')
    return { host, resolve, shown }
  }

  it('plays the host’s reaction in its slot, which is decorative and takes no space', async () => {
    const { host, resolve, shown } = setup()
    expect(host.slot.className).toBe('reaction-slot')
    expect(host.slot.getAttribute('aria-hidden')).toBe('true')
    host.handle({ type: 'first-exposure' })
    await settle()
    expect(resolve).toHaveBeenCalledWith(entry('teaching').id)
    expect(shown()?.dataset).toMatchObject({ intent: 'teaching', character: HOST })
    expect(host.playing).toBe('teaching')
  })

  it('shows nothing for answers that don’t call for a reaction', async () => {
    const { host, resolve, shown } = setup()
    host.handle({ type: 'answer', itemId: 'a', correct: true })
    host.handle({ type: 'answer', itemId: 'a', correct: false })
    await settle()
    expect(resolve).not.toHaveBeenCalled()
    expect(shown()).toBeNull()
  })

  it('comes on once per lesson, plays its clip once, and leaves', async () => {
    const { host, resolve, shown } = setup()
    host.handle({ type: 'first-exposure' })
    await settle()
    expect(shown()?.dataset.loop).toBe('false')
    host.handle({ type: 'answer', itemId: 'a', correct: false })
    host.handle({ type: 'answer', itemId: 'a', correct: false })
    await settle()
    expect(resolve).toHaveBeenCalledOnce()
    expect(shown()?.dataset.intent).toBe('teaching')
    const element = shown()!
    element.dispatchEvent(new Event(REACTION_END))
    expect(host.playing).toBeUndefined()
    expect(element.dataset.leaving).toBe('true')
    element.dispatchEvent(new Event('animationend'))
    expect(shown()).toBeNull()
    host.handle({ type: 'hint' })
    await settle()
    expect(resolve).toHaveBeenCalledOnce()
  })

  it('sometimes never comes on: each due reaction has APPEAR_CHANCE', async () => {
    const rolls = [APPEAR_CHANCE + 0.01, APPEAR_CHANCE + 0.2, APPEAR_CHANCE - 0.01]
    const { host, resolve, shown } = setup({ random: () => rolls.shift() ?? 1 })
    host.handle({ type: 'first-exposure' })
    host.handle({ type: 'hint' })
    await settle()
    expect(shown()).toBeNull()
    host.handle({ type: 'hint' })
    await settle()
    expect(resolve).toHaveBeenCalledOnce()
    expect(shown()?.dataset.intent).toBe('teaching')
  })

  it('ticks while a timer is late and stops when the learner answers', async () => {
    const { host, shown } = setup()
    host.handle({ type: 'timer', used: 0.5 })
    await settle()
    expect(shown()).toBeNull()
    host.handle({ type: 'timer', used: 0.75 })
    await settle()
    expect(shown()?.dataset.intent).toBe('time_ticking')
    host.handle({ type: 'timer-stop' })
    expect(shown()).toBeNull()
  })

  it('drops a ticking clock still loading when the learner answers first', async () => {
    const { host, shown } = setup()
    host.handle({ type: 'timer', used: 0.8 })
    host.handle({ type: 'timer-stop' })
    await settle()
    expect(shown()).toBeNull()
  })

  it('shows nothing when the asset isn’t cached and the device is offline', async () => {
    const { host, shown } = setup({ resolve: vi.fn(async () => null) })
    host.handle({ type: 'first-exposure' })
    await settle()
    expect(shown()).toBeNull()
    expect(host.slot.childElementCount).toBe(0)
  })

  it('shows nothing, and stops what is showing, when Character reactions is off', async () => {
    let on = true
    const { host, resolve, shown } = setup({ enabled: () => on })
    host.handle({ type: 'first-exposure' })
    await settle()
    expect(shown()).not.toBeNull()
    on = false
    host.handle({ type: 'hint' })
    await settle()
    expect(shown()).toBeNull()
    expect(resolve).toHaveBeenCalledOnce()
  })

  it('stores the day the signature played, and plays it once a day', async () => {
    const onSignature = vi.fn()
    const { host, shown } = setup({ onSignature })
    host.goalComplete(200, 199)
    await settle()
    expect(shown()?.dataset.intent).toBe('signature')
    expect(onSignature).toHaveBeenCalledWith(200)
    shown()!.dispatchEvent(new Event(REACTION_END))
    shown()!.dispatchEvent(new Event('animationend'))
    host.goalComplete(200)
    await settle()
    expect(shown()).toBeNull()
    expect(onSignature).toHaveBeenCalledOnce()

    const again = setup()
    again.host.goalComplete(200, 200)
    await settle()
    expect(again.shown()).toBeNull()
  })

  it('shows the poster frame under reduced motion', async () => {
    const { host, shown } = setup({ reducedMotion: true })
    host.handle({ type: 'first-exposure' })
    await settle()
    expect(shown()?.querySelector('.character-reaction-poster')?.getAttribute('src')).toBe(`/probe/${entry('teaching').poster}`)
  })

  it('ignores everything after dispose', async () => {
    const { host, shown } = setup()
    host.handle({ type: 'first-exposure' })
    host.dispose()
    await settle()
    host.handle({ type: 'hint' })
    await settle()
    expect(shown()).toBeNull()
  })

  it('a Speed round’s host is picked from the media service, with its reactions prefetched', async () => {
    const media = {
      pick: vi.fn(() => ({ hostId: HOST, scenes: {}, ids: [] })),
      prefetch: vi.fn(),
      resolve: vi.fn(async (id: string) => resolved(id)),
    }
    const host = speedReactionHost(document, media, { random: () => 0 })!
    expect(host.hostId).toBe(HOST)
    await settle()
    expect(media.prefetch).toHaveBeenCalledWith(
      mediaManifest.entries.filter((e) => e.family === 'reaction' && e.characterId === HOST).map((e) => e.id),
    )
    host.handle({ type: 'timer', used: 0.9 })
    await settle()
    expect(media.resolve).toHaveBeenCalledWith(entry('time_ticking').id)
    expect(speedReactionHost(document, { pick: () => undefined, prefetch: vi.fn() })).toBeUndefined()
  })
})
