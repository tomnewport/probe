/**
 * Tap a marking: a score excerpt whose German markings are tappable. Tapping one opens a card
 * over the score, beside the marking: what it means, how a conductor says it in rehearsal, and
 * "Add to review", which puts the marking's flashcards into the learner's review deck. The word
 * and then the rehearsal phrase are played as the card opens; each has a speaker button that
 * pulses while it plays. Done appears once every marking has been opened.
 */
import type { AudioClip, ScoreExcerpt, ScoreMarkingCard, VocabItem } from '../content/schema'
import type { LearnerRepository } from '../learner/repository'
import { addToReview, reviewCardIds } from '../phrasebook/deck'
import type { Marking } from '../score/map'
import type { LoadedExcerpt } from '../speed/find-the-place'
import type { PlayAudio } from './first-exposure'
import { germanForm, spokenForm } from './german-form'
import { renderGermanWord } from './word-breakdown'

/** A tappable marking with the records its card shows. */
export interface MarkingCard {
  marking: Marking
  /** What the marking means. */
  item: VocabItem
  /** How a conductor says it in rehearsal. */
  usage: VocabItem
}

/**
 * The excerpt's tappable markings, in map order: those the score links to a vocab item and a
 * usage phrase that are both in `vocab`. Other markings (e.g. Italian dynamics) aren't tappable.
 */
export function markingCards(score: Pick<ScoreExcerpt, 'markings'>, markings: readonly Marking[], vocab: readonly VocabItem[]): MarkingCard[] {
  const links = new Map<string, ScoreMarkingCard>((score.markings ?? []).map((m) => [m.markingId, m]))
  const byId = new Map(vocab.map((v) => [v.id, v]))
  return markings.flatMap((marking) => {
    const link = links.get(marking.id)
    const item = link && byId.get(link.vocabId)
    const usage = link && byId.get(link.usageId)
    return item && usage ? [{ marking, item, usage }] : []
  })
}

export const ADD_TO_REVIEW = 'Add to review'
export const IN_REVIEW = 'In review'

export interface ScoreMarkingsOptions {
  score: ScoreExcerpt
  excerpt: LoadedExcerpt
  cards: readonly MarkingCard[]
  /** The review deck "Add to review" writes to. */
  repo: Pick<LearnerRepository, 'getReview' | 'putReview'>
  /** Plays the marking or its usage phrase (a clip, or speech synthesis). */
  playAudio: PlayAudio
  stopSpokenAudio?: () => void
  /** Optional musical excerpt, with an ordinary media player for replay and seeking. */
  playback?: { url: string; source: AudioClip['source'] }
  /** Epoch ms clock: added cards are due now. */
  now?: () => number
  /** Called when the learner taps Done. */
  onDone?: () => void
}

const percent = (n: number, of: number) => `${(n / of) * 100}%`

/** Clear space between a marking and the outline drawn around it. */
const MARKING_PAD = '0.375rem'

/**
 * Renders the excerpt with a button over each tappable marking, and the card for the last one
 * tapped below it. Each marking button is focusable and named after the marking, so the screen
 * works with the keyboard and a screen reader.
 */
export function renderScoreMarkings(container: HTMLElement, opts: ScoreMarkingsOptions): { dispose(): void } {
  const { score, excerpt, cards, repo, playAudio } = opts
  const now = opts.now ?? Date.now
  const { map, svg } = excerpt
  const [vx, vy, vw, vh] = map.viewBox
  const doc = container.ownerDocument
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }
  const german = (tag: 'span' | 'p' | 'h3', text: string, className: string) => {
    const node = el(tag, className, text)
    node.lang = 'de'
    return node
  }

  const root = el('div', 'score-markings')
  const intro = el('p', 'score-markings-intro')
  const seen = new Set<string>()
  const progress = () => {
    intro.textContent =
      seen.size >= cards.length
        ? 'You’ve seen every marking. Tap Done to finish.'
        : `Tap each outlined marking to see and hear it. Seen ${seen.size} of ${cards.length}.`
  }
  progress()

  const playback = opts.playback && el('div', 'score-excerpt-playback')
  const music = playback && el('audio')
  if (playback && music && opts.playback) {
    const label = el('p', undefined, opts.playback.source === 'synthesized' ? 'Synthesised score playback' : 'Score playback')
    const error = el('p')
    error.setAttribute('role', 'status')
    error.hidden = true
    music.setAttribute('aria-label', label.textContent!)
    music.controls = true
    music.preload = 'none'
    music.src = opts.playback.url
    music.addEventListener('play', () => cancelSpeech())
    music.addEventListener('error', () => {
      error.textContent = 'The score audio could not be played. Try again online or download the track’s audio pack in Settings.'
      error.hidden = false
    })
    playback.append(label, music, error)
  }
  const pause = () => music?.pause()

  // Spoken audio: one run at a time. Starting a run, closing the card or playing the music
  // cancels the one before; `playing` is the speaker button that pulses.
  let run = 0
  let playing: HTMLButtonElement | undefined
  const markPlaying = (button?: HTMLButtonElement) => {
    playing?.classList.remove('is-playing')
    playing = button
    button?.classList.add('is-playing')
  }
  const cancelSpeech = () => {
    run++
    markPlaying(undefined)
    opts.stopSpokenAudio?.()
  }
  async function speak(queue: readonly { button: HTMLButtonElement; text: string; audioId?: string }[]) {
    const mine = ++run
    pause()
    for (const { button, text, audioId } of queue) {
      markPlaying(button)
      try {
        await playAudio({ audioId, text })
      } catch {
        // A clip that can't play shouldn't stop the card working.
      }
      if (mine !== run) return
    }
    markPlaying(undefined)
  }

  const figure = el('div', 'score-markings-score')
  const holder = doc.createElement('template')
  holder.innerHTML = svg
  const image = holder.content.querySelector('svg')
  if (!image) throw new Error(`Score ${score.id} has no SVG`)
  image.setAttribute('role', 'img')
  image.setAttribute('aria-label', `Score: ${score.title}`)
  image.removeAttribute('overflow')
  figure.append(image)

  const targets = el('div', 'score-markings-targets')
  const buttons = cards.map((card) => {
    const label = card.marking.text ?? germanForm(card.item)
    const button = el('button', 'score-marking')
    button.type = 'button'
    button.dataset.markingId = card.marking.id
    button.setAttribute('aria-label', `Marking: ${label}`)
    button.setAttribute('aria-pressed', 'false')
    const [x, y, w, h] = card.marking.box
    // The outline is padded out from the marking so the marking itself stays clear inside it.
    Object.assign(button.style, {
      left: `calc(${percent(x - vx, vw)} - ${MARKING_PAD})`,
      top: `calc(${percent(y - vy, vh)} - ${MARKING_PAD})`,
      width: `calc(${percent(w, vw)} + 2 * ${MARKING_PAD})`,
      height: `calc(${percent(h, vh)} + 2 * ${MARKING_PAD})`,
    })
    button.addEventListener('click', () => open(card, button))
    targets.append(button)
    return button
  })
  figure.append(targets)

  // The card floats over the score, beside the marking it explains.
  const panel = el('section', 'score-marking-card')
  panel.hidden = true
  const status = el('p', 'visually-hidden')
  status.setAttribute('role', 'status')

  figure.append(panel)

  // Done only appears once every marking has been opened.
  const done = el('button', 'score-markings-done', 'Done')
  done.type = 'button'
  done.hidden = true
  done.addEventListener('click', () => {
    cancelSpeech()
    pause()
    opts.onDone?.()
  })

  if (playback) root.append(playback)
  root.append(intro, figure, done, status)
  container.append(root)

  function close(refocus?: HTMLButtonElement) {
    cancelSpeech()
    panel.hidden = true
    figure.style.marginBottom = ''
    shown = undefined
    for (const b of buttons) b.setAttribute('aria-pressed', 'false')
    refocus?.focus()
  }
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return
    const from = buttons.find((b) => b.dataset.markingId === shown?.marking.id)
    close(from)
  })
  // A tap on the score away from a marking or the card dismisses the card.
  figure.addEventListener('click', (e) => {
    const target = e.target as Element
    if (!panel.hidden && !panel.contains(target) && !target.closest('.score-marking')) close()
  })

  let shown: MarkingCard | undefined

  async function inDeck(itemId: string): Promise<boolean> {
    for (const id of reviewCardIds(itemId)) if (!(await repo.getReview(id))) return false
    return true
  }

  function setAdded(button: HTMLButtonElement, word: string, added: boolean) {
    button.textContent = added ? IN_REVIEW : ADD_TO_REVIEW
    // The name starts with the visible label, then names the word (WCAG 2.5.3).
    button.setAttribute('aria-label', `${added ? IN_REVIEW : ADD_TO_REVIEW}: ${word}`)
    if (added) button.setAttribute('aria-disabled', 'true')
    else button.removeAttribute('aria-disabled')
  }

  const speakerIcon = () => {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = doc.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('focusable', 'false')
    const cone = doc.createElementNS(ns, 'path')
    cone.setAttribute('d', 'M4 9v6h4l5 4V5L8 9H4z')
    cone.setAttribute('fill', 'currentColor')
    const waves = doc.createElementNS(ns, 'path')
    waves.setAttribute('d', 'M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12')
    waves.setAttribute('fill', 'none')
    waves.setAttribute('stroke', 'currentColor')
    waves.setAttribute('stroke-width', '2')
    waves.setAttribute('stroke-linecap', 'round')
    svg.append(cone, waves)
    return svg
  }

  /** A speaker button that plays `text` alone; it pulses while its audio plays. */
  const speakerButton = (name: string, text: string, audioId: string | undefined) => {
    const button = el('button', 'score-marking-speak')
    button.type = 'button'
    button.setAttribute('aria-label', `${name}: ${text}`)
    button.append(speakerIcon())
    button.addEventListener('click', () => void speak([{ button, text, audioId }]))
    return button
  }

  function open(card: MarkingCard, from: HTMLButtonElement) {
    shown = card
    for (const b of buttons) b.setAttribute('aria-pressed', String(b === from))
    const word = germanForm(card.item)

    // A compound is split into its parts, each tappable for its English (#138). The card is named
    // by the word itself rather than by the heading, whose parts are buttons with their own names.
    const heading: HTMLElement = el('h3', 'score-marking-de')
    heading.lang = 'de'
    heading.append(renderGermanWord(doc, card.item))
    heading.tabIndex = -1
    panel.setAttribute('aria-label', word)

    const closeButton = el('button', 'score-marking-close', '×')
    closeButton.type = 'button'
    closeButton.setAttribute('aria-label', `Close: ${word}`)
    closeButton.addEventListener('click', () => close(from))

    const wordSpeaker = speakerButton('Play word', word, card.item.audioId)
    const phraseSpeaker = speakerButton('Play phrase', card.usage.de, card.usage.audioId)

    const top = el('div', 'score-marking-head')
    top.append(heading, wordSpeaker, closeButton)

    const printed = card.marking.text && card.marking.text !== word ? el('p', 'score-marking-printed', 'Printed: ') : undefined
    if (printed && card.marking.text) printed.append(german('span', card.marking.text, ''))

    const meaning = el('p', 'score-marking-en', card.item.en.join('; '))
    const notes = card.item.notes ? el('p', 'score-marking-notes', card.item.notes) : undefined

    const usage = el('div', 'score-marking-usage')
    const phrase = el('div', 'score-marking-phrase')
    phrase.append(german('p', card.usage.de, 'score-marking-usage-de'), phraseSpeaker)
    usage.append(el('h4', undefined, 'In rehearsal'), phrase, el('p', 'score-marking-usage-en', card.usage.en[0]))

    const add = el('button', 'score-marking-add')
    add.type = 'button'
    setAdded(add, word, false)
    add.addEventListener('click', async () => {
      if (add.getAttribute('aria-disabled') === 'true') return
      add.setAttribute('aria-disabled', 'true')
      try {
        await addToReview(repo, card.item.id, now())
        setAdded(add, word, true)
        status.textContent = `${word} added to review.`
      } catch {
        add.removeAttribute('aria-disabled')
        status.textContent = `Couldn’t add ${word} to review. Try again.`
      }
    })

    const parts: (HTMLElement | undefined)[] = [top, printed, meaning, notes, usage, add]
    panel.replaceChildren(...parts.filter((n): n is HTMLElement => !!n))

    // The card floats over the score, as close to centred on its marking as the score's width
    // allows (the CSS clamps it). It tries just below the marking, then just above it, and
    // takes the first spot that covers no other marking; failing both (a short score), it sits
    // directly under the score. Whatever hangs below the score is made room for, so the card
    // never covers Done.
    const [x, y, w, h] = card.marking.box
    const gap = '1.5rem'
    const spots = [
      () => Object.assign(panel.style, { top: `calc(${percent(y - vy + h, vh)} + ${gap})`, bottom: '' }),
      () => Object.assign(panel.style, { top: '', bottom: `calc(${percent(vh - (y - vy), vh)} + ${gap})` }),
      () => Object.assign(panel.style, { top: 'calc(100% + 0.5rem)', bottom: '' }),
    ]
    // Centred on the marking, kept 0.5rem inside the score's edges (the card is min(22rem, 100% - 1rem) wide).
    const width = 'min(22rem, 100% - 1rem)'
    panel.style.left = `clamp(0.5rem, calc(${percent(x - vx + w / 2, vw)} - ${width} / 2), calc(100% - ${width} - 0.5rem))`
    figure.style.marginBottom = ''
    spots[0]()
    panel.hidden = false
    const box = figure.getBoundingClientRect()
    if (box.height) {
      // Each other marking's tap target is at least 44px square.
      const targets = buttons
        .filter((b) => b !== from)
        .map((b) => {
          const r = b.getBoundingClientRect()
          const hw = Math.max(r.width, 44) / 2
          const hh = Math.max(r.height, 44) / 2
          const mx = r.left + r.width / 2
          const my = r.top + r.height / 2
          return { left: mx - hw, right: mx + hw, top: my - hh, bottom: my + hh }
        })
      const fits = (i: number) => {
        spots[i]()
        const c = panel.getBoundingClientRect()
        const inside = i !== 1 || c.top >= box.top
        return inside && !targets.some((t) => c.left < t.right && c.right > t.left && c.top < t.bottom && c.bottom > t.top)
      }
      if (!fits(0) && !fits(1)) spots[2]()
      const overhang = panel.getBoundingClientRect().bottom - box.bottom
      if (overhang > 0) figure.style.marginBottom = `${Math.ceil(overhang) + 8}px`
    }
    panel.scrollIntoView?.({ block: 'nearest' })
    heading.focus({ preventScroll: true })

    from.classList.add('is-seen')
    seen.add(card.marking.id)
    progress()
    if (seen.size >= cards.length && done.hidden) {
      done.hidden = false
      status.textContent = 'You’ve seen every marking. Done is now available.'
    }

    void speak([
      { button: wordSpeaker, text: spokenForm(card.item), audioId: card.item.audioId },
      { button: phraseSpeaker, text: card.usage.de, audioId: card.usage.audioId },
    ])

    void inDeck(card.item.id)
      .then((added) => {
        if (shown === card && added) setAdded(add, word, true)
      })
      .catch(() => {})
  }

  return {
    dispose: () => {
      cancelSpeech()
      pause()
    },
  }
}
