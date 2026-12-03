/**
 * Character scenes: a short exchange between one or two cast characters, shown before the
 * exercise it introduces. Each line appears in a speech bubble next to its speaker and plays
 * its clip (or browser speech); the learner taps to advance, can replay a line, reveal its
 * English, or skip the scene.
 */
import { speakerLabel, type Character } from '../content/cast'
import type { CharacterImages } from '../content/characters'
import type { Scene } from '../content/schema'
import { characterImg } from '../characters/image'
import { speakGerman, type PlayAudio } from './first-exposure'

/** A cast member as `content/cast.json` lists them; `images` is absent in tests and older builds. */
export type SceneCastMember = Character & { images?: CharacterImages }
export type SceneCast = readonly SceneCastMember[]

/** How a scene ended: every line was shown, or the learner skipped it. */
export type SceneEnd = 'finished' | 'skipped'

export interface SceneOptions {
  scene: Scene
  /** The cast, for names ("Karl · Pförtner") and pose images. */
  cast?: SceneCast
  /** App base URL for the pose images; without it no images are shown. */
  base?: string
  /** Plays a line's clip, falling back to speech; defaults to speech synthesis only. */
  playLine?: PlayAudio & { stop?: () => void }
  /** Whether sound is on (the Sound setting). Read before each line; defaults to on. */
  soundOn?: () => boolean | Promise<boolean>
  /** Skips the entrance animation. Defaults to the `prefers-reduced-motion` media query. */
  reducedMotion?: boolean
  /** Moves focus to Next once the scene is shown (e.g. mid-exercise, where nothing else has focus). */
  autofocus?: boolean
}

export interface ScenePlayer {
  root: HTMLElement
  /** Resolves when the scene ends; the scene is then removed. */
  done: Promise<SceneEnd>
  /** Stops audio and removes the scene without resolving `done` as finished (it resolves as skipped). */
  dispose(): void
}

const prefersReducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

let nextSceneId = 0

/** Renders a scene into `container` and plays its lines one at a time. */
export function renderScene(container: HTMLElement, opts: SceneOptions): ScenePlayer {
  const doc = container.ownerDocument
  const { scene } = opts
  const cast = opts.cast ?? []
  const playLine = opts.playLine ?? ((word: { text: string }) => speakGerman(word.text))
  const stopLine = () => opts.playLine?.stop?.() ?? globalThis.speechSynthesis?.cancel()
  const soundOn = opts.soundOn ?? (() => true)
  const id = `scene-${++nextSceneId}`

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const e = doc.createElement(tag)
    if (className) e.className = className
    if (text !== undefined) e.textContent = text
    return e
  }
  const button = (className: string, text: string) => {
    const b = el('button', className, text)
    b.type = 'button'
    return b
  }

  const root = el('section', 'scene')
  root.setAttribute('aria-label', 'Scene')
  if (!(opts.reducedMotion ?? prefersReducedMotion())) root.classList.add('scene-animate')

  // One column per character: the speech bubble sits above the speaker's pose.
  const stage = el('div', 'scene-stage')
  const slots = new Map<string, HTMLElement>()
  for (const { characterId, pose } of scene.characters) {
    const column = el('div', 'scene-character')
    column.dataset.characterId = characterId
    const slot = el('div', 'scene-bubble-slot')
    column.append(slot)
    const image = cast.find((c) => c.characterId === characterId)?.images?.poses[pose]
    if (image && opts.base !== undefined) column.append(characterImg(image, opts.base, doc))
    slots.set(characterId, slot)
    stage.append(column)
  }

  // Lines are announced through a live region, since the bubble moves between speakers.
  const announcer = el('p', 'visually-hidden scene-announcer')
  announcer.setAttribute('aria-live', 'polite')
  const progress = el('p', 'scene-progress')
  const replay = button('scene-replay', 'Replay line')
  const next = button('scene-next', 'Next')
  const skip = button('scene-skip', 'Skip scene')
  const controls = el('div', 'scene-controls')
  controls.append(replay, next, skip)
  // The progress line and controls stay on screen (CSS keeps them above the phone tab bar).
  const footer = el('div', 'scene-footer')
  footer.append(progress, controls)
  root.append(stage, footer, announcer)
  container.append(root)

  let index = -1
  let ended = false
  let resolveDone: (end: SceneEnd) => void = () => {}
  const done = new Promise<SceneEnd>((resolve) => (resolveDone = resolve))

  const play = async (line: Scene['lines'][number]) => {
    stopLine()
    let on: boolean
    try {
      on = await soundOn()
    } catch {
      on = false
    }
    if (ended || scene.lines[index] !== line) return
    replay.hidden = !on
    if (on) void Promise.resolve(playLine({ audioId: line.audioId, text: line.de })).catch(() => undefined)
  }

  const show = (i: number) => {
    index = i
    const line = scene.lines[i]
    const label = speakerLabel(cast, { characterId: line.characterId }) || line.characterId
    for (const [characterId, slot] of slots) {
      slot.replaceChildren()
      slot.parentElement!.dataset.speaking = String(characterId === line.characterId)
    }
    const bubble = el('div', 'scene-bubble')
    const name = el('p', 'scene-speaker', label)
    const german = el('p', 'scene-line', line.de)
    german.lang = 'de'
    const english = el('p', 'scene-english', line.en)
    english.id = `${id}-en-${i}`
    english.hidden = true
    const reveal = button('scene-reveal', 'Show English')
    reveal.setAttribute('aria-expanded', 'false')
    reveal.setAttribute('aria-controls', english.id)
    reveal.addEventListener('click', () => {
      english.hidden = !english.hidden
      reveal.setAttribute('aria-expanded', String(!english.hidden))
      reveal.textContent = english.hidden ? 'Show English' : 'Hide English'
    })
    bubble.append(name, german, reveal, english)
    slots.get(line.characterId)?.append(bubble)
    progress.textContent = `Line ${i + 1} of ${scene.lines.length}`
    next.textContent = i === scene.lines.length - 1 ? 'Continue' : 'Next'
    const announcement = `${label}: ${line.de}`
    if (i === 0) {
      // The live region was added to the page in this same task; many screen readers ignore
      // text that arrives with a new region, so announce the first line on the next frame.
      const announceFirst = () => {
        if (!ended && index === 0) announcer.textContent = announcement
      }
      if (typeof globalThis.requestAnimationFrame === 'function') requestAnimationFrame(announceFirst)
      else setTimeout(announceFirst, 0)
    } else {
      announcer.textContent = announcement
    }
    void play(line)
  }

  const end = (how: SceneEnd) => {
    if (ended) return
    ended = true
    stopLine()
    root.remove()
    resolveDone(how)
  }

  const advance = () => {
    if (ended) return
    if (index < scene.lines.length - 1) show(index + 1)
    else end('finished')
  }

  next.addEventListener('click', advance)
  skip.addEventListener('click', () => end('skipped'))
  replay.addEventListener('click', () => void play(scene.lines[index]))
  // Tapping the stage (but not a button in it, such as Show English) also advances.
  stage.addEventListener('click', (e) => {
    if (!(e.target as Element).closest('button')) advance()
  })

  show(0)
  if (opts.autofocus) next.focus()

  return { root, done, dispose: () => end('skipped') }
}
