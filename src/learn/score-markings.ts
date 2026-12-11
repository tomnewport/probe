/**
 * Tap a marking: a score excerpt whose German markings are tappable. Tapping one opens its
 * vocab card: what it means, how a conductor says it in rehearsal, audio for both, and
 * "Add to review", which puts the marking's flashcards into the learner's review deck.
 */
import type { AudioClip, ScoreExcerpt, ScoreMarkingCard, VocabItem } from '../content/schema'
import type { LearnerRepository } from '../learner/repository'
import { addToReview, reviewCardIds } from '../phrasebook/deck'
import type { Marking } from '../score/map'
import type { LoadedExcerpt } from '../speed/find-the-place'
import type { PlayAudio } from './first-exposure'
import { germanForm } from './german-form'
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
  const intro = el('p', 'score-markings-intro', 'Tap a marking in the score to see what it means and how a conductor says it.')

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
    music.addEventListener('play', () => opts.stopSpokenAudio?.())
    music.addEventListener('error', () => {
      error.textContent = 'The score audio could not be played. Try again online or download the track’s audio pack in Settings.'
      error.hidden = false
    })
    playback.append(label, music, error)
  }
  const pause = () => music?.pause()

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
    Object.assign(button.style, { left: percent(x - vx, vw), top: percent(y - vy, vh), width: percent(w, vw), height: percent(h, vh) })
    button.addEventListener('click', () => open(card, button))
    targets.append(button)
    return button
  })
  figure.append(targets)

  const panel = el('section', 'score-marking-card')
  panel.hidden = true
  const status = el('p', 'visually-hidden')
  status.setAttribute('role', 'status')

  const done = el('button', 'score-markings-done', 'Done')
  done.type = 'button'
  done.addEventListener('click', () => {
    pause()
    opts.onDone?.()
  })

  if (playback) root.append(playback)
  root.append(intro, figure, panel, done, status)
  container.append(root)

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

    const printed = card.marking.text && card.marking.text !== word ? el('p', 'score-marking-printed', 'Printed: ') : undefined
    if (printed && card.marking.text) printed.append(german('span', card.marking.text, ''))

    const meaning = el('p', 'score-marking-en', card.item.en.join('; '))
    const notes = card.item.notes ? el('p', 'score-marking-notes', card.item.notes) : undefined

    const play = (text: string, audioId: string | undefined, name: string) => {
      const button = el('button', 'score-marking-play', name)
      button.type = 'button'
      button.setAttribute('aria-label', `${name}: ${text}`)
      button.addEventListener('click', () => {
        pause()
        void playAudio({ audioId, text })
      })
      return button
    }

    const usage = el('div', 'score-marking-usage')
    const usageTitle = el('h4', undefined, 'In rehearsal')
    usage.append(
      usageTitle,
      german('p', card.usage.de, 'score-marking-usage-de'),
      el('p', 'score-marking-usage-en', card.usage.en[0]),
      play(card.usage.de, card.usage.audioId, 'Play phrase'),
    )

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

    const actions = el('div', 'score-marking-actions')
    actions.append(play(word, card.item.audioId, 'Play word'), add)

    panel.replaceChildren(...[heading, printed, meaning, notes, actions, usage].filter((n): n is HTMLElement => !!n))
    panel.hidden = false
    heading.focus()

    void inDeck(card.item.id)
      .then((added) => {
        if (shown === card && added) setAdded(add, word, true)
      })
      .catch(() => {})
  }

  return { dispose: pause }
}
