/**
 * Character scenes: a short exchange between one or two cast characters, shown before the
 * exercise it introduces. Each line appears in a full-width speech bubble whose tail points at
 * its speaker, and plays its clip (or browser speech). The bubble holds a speaker icon to hear
 * the line again and a small DE/EN switch to read it in English; the learner taps Next (or the
 * stage) to advance, or the small Skip at the top to skip the scene. Lines already said stay
 * above, like a chat, so the learner can scroll back through the conversation; when the
 * current line is scrolled out of view, a round ↓ button brings it back.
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
  const reduced = opts.reducedMotion ?? prefersReducedMotion()
  if (!reduced) root.classList.add('scene-animate')

  // One column per character, with their pose. The line's bubble spans the stage above them,
  // its tail pointing at the speaker's column.
  const stage = el('div', 'scene-stage')
  const columns = new Map<string, HTMLElement>()
  for (const { characterId, pose } of scene.characters) {
    const column = el('div', 'scene-character')
    column.dataset.characterId = characterId
    const image = cast.find((c) => c.characterId === characterId)?.images?.poses[pose]
    if (image && opts.base !== undefined) column.append(characterImg(image, opts.base, doc))
    columns.set(characterId, column)
    stage.append(column)
  }
  const slot = el('div', 'scene-bubble-slot')
  // The lines already said, oldest first.
  const log = el('ol', 'scene-log')
  log.setAttribute('aria-label', 'Earlier lines')
  log.hidden = true

  // Lines are announced through a live region, since the bubble changes speaker.
  const announcer = el('p', 'visually-hidden scene-announcer')
  announcer.setAttribute('aria-live', 'polite')
  const progress = el('p', 'scene-progress')
  const skip = button('scene-skip', 'Skip')
  skip.setAttribute('aria-label', 'Skip scene')
  const top = el('div', 'scene-top')
  top.append(progress, skip)
  const replay = button('scene-replay', '')
  replay.setAttribute('aria-label', 'Replay line')
  replay.title = 'Replay line'
  replay.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></svg>'
  const next = button('scene-next', 'Next')
  // Next stays on screen (CSS keeps it above the phone tab bar).
  const footer = el('div', 'scene-footer')
  footer.append(next)
  // Back to the line being said, shown while it's scrolled out of view.
  const latest = button('scene-latest', '')
  latest.setAttribute('aria-label', 'Back to the latest line')
  latest.title = 'Back to the latest line'
  latest.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 4v15M5 12l7 7 7-7" /></svg>'
  latest.hidden = true
  footer.prepend(latest)
  root.append(top, log, slot, stage, footer, announcer)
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
    for (const [characterId, column] of columns) column.dataset.speaking = String(characterId === line.characterId)
    const order = scene.characters.findIndex((c) => c.characterId === line.characterId)
    const bubble = el('div', 'scene-bubble')
    bubble.dataset.speaker = line.characterId
    bubble.style.setProperty('--tail', `${((Math.max(order, 0) + 0.5) / scene.characters.length) * 100}%`)
    const name = el('p', 'scene-speaker', label)
    const german = el('p', 'scene-line', line.de)
    german.lang = 'de'
    const english = el('p', 'scene-english', line.en)
    english.lang = 'en'
    english.hidden = true
    // DE/EN: which language the bubble shows. Each line starts in German.
    const languages = el('div', 'scene-lang')
    languages.setAttribute('role', 'group')
    languages.setAttribute('aria-label', 'Language')
    const de = button('scene-lang-option', 'DE')
    de.title = 'German'
    const en = button('scene-lang-option', 'EN')
    en.title = 'English'
    const choose = (english_: boolean) => {
      german.hidden = english_
      english.hidden = !english_
      de.setAttribute('aria-pressed', String(!english_))
      en.setAttribute('aria-pressed', String(english_))
    }
    de.addEventListener('click', () => choose(false))
    en.addEventListener('click', () => choose(true))
    choose(false)
    languages.append(de, en)
    const head = el('div', 'scene-bubble-head')
    head.append(name, languages, replay)
    bubble.append(head, german, english)
    // The line before this one joins the log above.
    if (i > 0) {
      const before = scene.lines[i - 1]
      const past = el('li', 'scene-past')
      past.dataset.side = scene.characters.findIndex((c) => c.characterId === before.characterId) > 0 ? 'right' : 'left'
      const said = el('p', 'scene-past-line', before.de)
      said.lang = 'de'
      past.append(el('p', 'scene-past-speaker', speakerLabel(cast, { characterId: before.characterId }) || before.characterId), said)
      log.append(past)
      log.hidden = false
    }
    bubble.classList.add('scene-bubble-current')
    slot.replaceChildren(bubble)
    if (i > 0) slot.scrollIntoView?.({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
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
    watch?.disconnect()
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
  latest.addEventListener('click', () => {
    slot.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
    next.focus({ preventScroll: true })
  })
  // The ↓ button shows while the current line is out of view (not where the browser can't tell).
  const Observer = doc.defaultView?.IntersectionObserver
  let watch: IntersectionObserver | undefined
  if (Observer) {
    watch = new Observer((entries) => {
      for (const entry of entries) latest.hidden = entry.isIntersecting || ended
    })
    watch.observe(slot)
  }
  stage.addEventListener('click', (e) => {
    if (!(e.target as Element).closest('button')) advance()
  })

  show(0)
  if (opts.autofocus) next.focus()

  return { root, done, dispose: () => end('skipped') }
}
