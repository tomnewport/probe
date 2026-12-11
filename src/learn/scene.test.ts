// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { characterImages } from '../content/characters'
import type { Scene } from '../content/schema'
import { renderScene, type SceneCast } from './scene'
import type { PlayAudio } from './first-exposure'

const member = (characterId: string, name: string, role: string) => {
  const c = { characterId, name, role, speakerAliases: [name], voice: { languageCode: 'de-DE', name: `de-DE-${name}` }, poses: ['neutral', 'action', 'reward'] }
  return { ...c, images: characterImages(c) }
}
const cast: SceneCast = [member('karl', 'Karl', 'Pförtner'), member('mira', 'Mira', 'Soprano')]

const scene: Scene = {
  characters: [
    { characterId: 'karl', pose: 'action' },
    { characterId: 'mira', pose: 'neutral' },
  ],
  lines: [
    { characterId: 'karl', de: 'Guten Morgen!', en: 'Good morning!', audioId: 'a.1' },
    { characterId: 'mira', de: 'Ich bin neu hier.', en: 'I’m new here.' },
    { characterId: 'karl', de: 'Willkommen!', en: 'Welcome!' },
  ],
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('renderScene', () => {
  let container: HTMLElement
  beforeEach(() => {
    document.body.innerHTML = '<div id="c"></div>'
    container = document.getElementById('c')!
  })
  const q = <T extends Element = HTMLElement>(s: string) => container.querySelector<T & Element>(s) as T
  const buttonNamed = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!
  const speaking = () => q<HTMLElement>('.scene-bubble-current')?.dataset.speaker

  it('shows each character’s pose image with alt text, and the current line in a bubble next to its speaker', () => {
    renderScene(container, { scene, cast, base: '/probe/', playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    const region = q('section.scene')
    expect(region.getAttribute('aria-label')).toBe('Scene')
    const imgs = [...container.querySelectorAll('img')]
    expect(imgs.map((i) => [i.getAttribute('src'), i.alt])).toEqual([
      ['/probe/characters/karl-action.webp', 'Karl, action pose'],
      ['/probe/characters/mira-neutral.webp', 'Mira, neutral pose'],
    ])
    expect(speaking()).toBe('karl')
    expect(q('.scene-speaker').textContent).toBe('Karl · Pförtner')
    expect(q('.scene-line').textContent).toBe('Guten Morgen!')
    expect(q('.scene-line').lang).toBe('de')
    expect(q('.scene-progress').textContent).toBe('Line 1 of 3')
    // The speaking character is marked, and the bubble's tail points at them (the first of two).
    expect(q<HTMLElement>('.scene-character[data-character-id="karl"]').dataset.speaking).toBe('true')
    expect(q<HTMLElement>('.scene-character[data-character-id="mira"]').dataset.speaking).toBe('false')
    expect(q<HTMLElement>('.scene-bubble').style.getPropertyValue('--tail')).toBe('25%')
    // The bubble holds the replay icon and the DE/EN switch; Next is the one button in the
    // footer CSS keeps above the phone tab bar; a small Skip sits on top with the line count.
    const bubble = q('.scene-bubble')
    expect(bubble.contains(buttonNamed('Replay line'))).toBe(true)
    expect(bubble.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Language')
    expect(q('.scene-footer').contains(buttonNamed('Next'))).toBe(true)
    expect(q('.scene-top').contains(buttonNamed('Skip scene'))).toBe(true)
    expect(buttonNamed('Skip scene').textContent).toBe('Skip')
    buttonNamed('Next').click()
    expect(q<HTMLElement>('.scene-bubble').style.getPropertyValue('--tail')).toBe('75%')
  })

  it('announces each line with its speaker', async () => {
    renderScene(container, { scene, cast, playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    const live = q('[aria-live="polite"]')
    // The region is inserted empty, so the first line is a change screen readers announce.
    expect(live.textContent).toBe('')
    await settle()
    expect(live.textContent).toBe('Karl · Pförtner: Guten Morgen!')
    buttonNamed('Next').click()
    expect(live.textContent).toBe('Mira · Soprano: Ich bin neu hier.')
  })

  it('doesn’t announce the first line late over a later one, or after the scene ends', async () => {
    renderScene(container, { scene, cast, playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    const live = q('[aria-live="polite"]')
    buttonNamed('Next').click()
    await settle()
    expect(live.textContent).toBe('Mira · Soprano: Ich bin neu hier.')

    container.replaceChildren()
    const player = renderScene(container, { scene, cast, playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    const live2 = player.root.querySelector('[aria-live="polite"]')!
    player.dispose()
    await settle()
    expect(live2.textContent).toBe('')
  })

  it('shows the German, with a DE/EN switch to read the line in English', () => {
    renderScene(container, { scene, cast, playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    const english = q('.scene-english')
    expect(english.hidden).toBe(true)
    expect(q('.scene-line').hidden).toBe(false)
    expect(buttonNamed('DE').getAttribute('aria-pressed')).toBe('true')
    expect(buttonNamed('EN').getAttribute('aria-pressed')).toBe('false')
    buttonNamed('EN').click()
    expect(english.hidden).toBe(false)
    expect(english.textContent).toBe('Good morning!')
    expect(english.lang).toBe('en')
    expect(q('.scene-line').hidden).toBe(true)
    expect(buttonNamed('EN').getAttribute('aria-pressed')).toBe('true')
    buttonNamed('DE').click()
    expect(q('.scene-line').hidden).toBe(false)
    expect(english.hidden).toBe(true)
    // Switching doesn't advance; the next line starts in German again.
    buttonNamed('EN').click()
    expect(q('.scene-progress').textContent).toBe('Line 1 of 3')
    buttonNamed('Next').click()
    expect(q('.scene-english').hidden).toBe(true)
    expect(buttonNamed('DE').getAttribute('aria-pressed')).toBe('true')
  })

  it('keeps the lines already said above, like a chat, to scroll back through', () => {
    renderScene(container, { scene, cast, playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    const log = q('.scene-log')
    expect(log.hidden).toBe(true)
    buttonNamed('Next').click()
    buttonNamed('Next').click()
    expect(log.hidden).toBe(false)
    expect(log.getAttribute('aria-label')).toBe('Earlier lines')
    const past = [...log.querySelectorAll<HTMLElement>('.scene-past')]
    expect(past.map((li) => [li.dataset.side, li.querySelector('.scene-past-speaker')!.textContent, li.querySelector('.scene-past-line')!.textContent])).toEqual([
      ['left', 'Karl · Pförtner', 'Guten Morgen!'],
      ['right', 'Mira · Soprano', 'Ich bin neu hier.'],
    ])
    expect(log.querySelector<HTMLElement>('.scene-past-line')!.lang).toBe('de')
    // The current line is the only full bubble.
    expect(container.querySelectorAll('.scene-bubble')).toHaveLength(1)
    expect(q('.scene-bubble-current .scene-line').textContent).toBe('Willkommen!')
  })

  it('offers ↓ back to the latest line while it is scrolled out of view', () => {
    let callback: (entries: { isIntersecting: boolean }[]) => void = () => {}
    const observe = vi.fn()
    const disconnect = vi.fn()
    class FakeObserver {
      constructor(cb: typeof callback) {
        callback = cb
      }
      observe = observe
      disconnect = disconnect
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    try {
      const player = renderScene(container, { scene, cast, playLine: vi.fn<PlayAudio>(), reducedMotion: true })
      const latest = buttonNamed('Back to the latest line')
      expect(observe).toHaveBeenCalledWith(q('.scene-bubble-slot'))
      expect(latest.hidden).toBe(true)
      callback([{ isIntersecting: false }])
      expect(latest.hidden).toBe(false)
      const scroll = vi.fn()
      q('.scene-bubble-slot').scrollIntoView = scroll
      latest.click()
      expect(scroll).toHaveBeenCalled()
      expect(document.activeElement).toBe(buttonNamed('Next'))
      callback([{ isIntersecting: true }])
      expect(latest.hidden).toBe(true)
      player.dispose()
      expect(disconnect).toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('advances on Next or a tap on the stage, and ends after the last line', async () => {
    const player = renderScene(container, { scene, cast, playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    buttonNamed('Next').click()
    expect(speaking()).toBe('mira')
    q('.scene-stage').click()
    expect(speaking()).toBe('karl')
    expect(q('.scene-line').textContent).toBe('Willkommen!')
    expect(buttonNamed('Next')).toBeUndefined()
    buttonNamed('Continue').click()
    await expect(player.done).resolves.toBe('finished')
    expect(container.querySelector('.scene')).toBeNull()
  })

  it('can be skipped, stopping the line playing', async () => {
    const playLine = Object.assign(vi.fn<PlayAudio>(), { stop: vi.fn() })
    const player = renderScene(container, { scene, cast, playLine, reducedMotion: true })
    playLine.stop.mockClear()
    buttonNamed('Skip scene').click()
    await expect(player.done).resolves.toBe('skipped')
    expect(playLine.stop).toHaveBeenCalled()
    expect(container.querySelector('.scene')).toBeNull()
  })

  it('plays each line’s clip (or its German for speech) and replays it', async () => {
    const playLine = vi.fn<PlayAudio>()
    renderScene(container, { scene, cast, playLine, reducedMotion: true })
    await settle()
    expect(playLine).toHaveBeenLastCalledWith({ audioId: 'a.1', text: 'Guten Morgen!' })
    buttonNamed('Next').click()
    await settle()
    expect(playLine).toHaveBeenLastCalledWith({ audioId: undefined, text: 'Ich bin neu hier.' })
    buttonNamed('Replay line').click()
    await settle()
    expect(playLine).toHaveBeenCalledTimes(3)
    expect(playLine).toHaveBeenLastCalledWith({ audioId: undefined, text: 'Ich bin neu hier.' })
  })

  it('plays nothing when sound is off, and offers no replay', async () => {
    const playLine = vi.fn<PlayAudio>()
    renderScene(container, { scene, cast, playLine, soundOn: async () => false, reducedMotion: true })
    await settle()
    expect(buttonNamed('Replay line').hidden).toBe(true)
    buttonNamed('Next').click()
    await settle()
    expect(playLine).not.toHaveBeenCalled()
  })

  it('has an entrance animation, except under reduced motion', () => {
    renderScene(container, { scene, cast, playLine: vi.fn<PlayAudio>(), reducedMotion: false })
    expect(q('.scene').classList.contains('scene-animate')).toBe(true)
    container.replaceChildren()
    renderScene(container, { scene, cast, playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    expect(q('.scene').classList.contains('scene-animate')).toBe(false)
  })

  it('follows prefers-reduced-motion by default', () => {
    const matchMedia = vi.fn((query: string) => ({ matches: query.includes('reduce') }))
    vi.stubGlobal('matchMedia', matchMedia)
    try {
      renderScene(container, { scene, cast, playLine: vi.fn<PlayAudio>() })
      expect(q('.scene').classList.contains('scene-animate')).toBe(false)
      expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('is keyboard usable: buttons only, and Next can take focus', () => {
    renderScene(container, { scene, cast, playLine: vi.fn<PlayAudio>(), reducedMotion: true, autofocus: true })
    expect(document.activeElement).toBe(buttonNamed('Next'))
    for (const b of container.querySelectorAll('button')) expect(b.type).toBe('button')
  })

  it('shows names without images when there is no base or the cast has none', () => {
    renderScene(container, { scene, cast: [], playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    expect(container.querySelectorAll('img')).toHaveLength(0)
    expect(q('.scene-speaker').textContent).toBe('karl')
  })
})
