import type { ContentBundle } from '../content/schema'
import { createAudioPlayer, type PlayAudio } from '../learn/first-exposure'
import { spokenForm } from '../learn/german-form'
import { renderGermanWord } from '../learn/word-breakdown'
import { renderWordInfoDisclosure } from '../learn/word-info'
import type { ScreenId } from '../shell/routes'
import { addToReview, isInDeck, type DeckRepository } from './deck'
import { buildEntries, matches, type PhrasebookEntry } from './search'

export type PhrasebookContent = Pick<ContentBundle, 'vocab' | 'audio'>

export interface PhrasebookOptions {
  /** The element inside the Phrasebook screen, below its `h1`, that the phrasebook renders into. */
  root: HTMLElement
  content: Promise<PhrasebookContent>
  repo: Promise<DeckRepository>
  /** App base URL (`import.meta.env.BASE_URL`), for audio clips. */
  base: string
  /** Plays an entry's audio; defaults to `createAudioPlayer` over the bundle's clips. */
  playAudio?: PlayAudio
  /** The clock, in epoch ms (tests pass a fixed one). */
  now?: () => number
}

export interface Phrasebook {
  /** Call whenever the shell shows a screen; returns when the Phrasebook has rendered. */
  onScreen(screen: ScreenId): Promise<void>
}

const SCREEN: ScreenId = 'phrasebook'
const ADD = 'Add to review'
const IN_DECK = 'In review'

const countLabel = (shown: number, query: string) =>
  shown === 0
    ? `No entries match “${query.trim()}”.`
    : `${shown} ${shown === 1 ? 'entry' : 'entries'}`

/**
 * The Phrasebook screen: every vocab item from the content bundle, searchable by German
 * or English (umlaut-insensitive, see `./search.ts`). Entries with an audio clip have a
 * Play button, and "Add to review" puts the entry's cards into the learner's review deck.
 *
 * Everything comes from the precached content bundle and IndexedDB, so it works offline;
 * audio plays from the downloaded pack, or by speech synthesis when the clip can't be played.
 * If IndexedDB can't be opened, lookup and audio still work; only adding to review fails.
 * The list is built once; each later visit refreshes which entries are already in review.
 */
export function mountPhrasebook({ root, content, repo, base, playAudio, now = Date.now }: PhrasebookOptions): Phrasebook {
  const doc = root.ownerDocument
  let rendered: Promise<void> | undefined
  const buttons = new Map<string, HTMLButtonElement>()
  // Only "Add to review" and the in-review refresh need the learner's deck, so lookup and
  // audio still work when IndexedDB can't be opened. Each use awaits (and handles) `repo`
  // itself; this just stops an early rejection being reported as unhandled.
  repo.catch(() => {})

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }

  const setInDeck = (button: HTMLButtonElement, german: string, inDeck: boolean) => {
    button.textContent = inDeck ? IN_DECK : ADD
    // The name starts with the visible label, then names the entry (WCAG 2.5.3).
    button.setAttribute('aria-label', `${inDeck ? IN_DECK : ADD}: ${german}`)
    if (inDeck) button.setAttribute('aria-disabled', 'true')
    else button.removeAttribute('aria-disabled')
  }

  async function refreshDeck(): Promise<void> {
    const learner = await repo
    const scheduled = new Set((await learner.listReviews()).map((r) => r.id))
    for (const [itemId, button] of buttons) setInDeck(button, button.dataset.german ?? '', isInDeck(itemId, scheduled))
  }

  async function render(): Promise<void> {
    try {
      const bundle = await content
      const play = playAudio ?? createAudioPlayer({ clips: bundle.audio, base })
      const clips = new Set(bundle.audio.map((c) => c.id))
      const entries = buildEntries(bundle.vocab)

      const form = el('form', undefined, 'phrasebook-search')
      form.setAttribute('role', 'search')
      form.addEventListener('submit', (e) => e.preventDefault())
      const label = el('label', 'Search German or English')
      label.htmlFor = 'phrasebook-query'
      const input = el('input')
      input.id = 'phrasebook-query'
      input.type = 'search'
      input.autocomplete = 'off'
      input.setAttribute('autocapitalize', 'off')
      input.setAttribute('autocorrect', 'off')
      input.spellcheck = false
      form.append(label, input)

      const count = el('p', countLabel(entries.length, ''), 'phrasebook-count')
      count.setAttribute('role', 'status')
      const announcer = el('p', undefined, 'visually-hidden')
      announcer.setAttribute('role', 'status')

      const list = el('ul', undefined, 'phrasebook-entries')
      const rows = entries.map((entry) => {
        const li = row(entry, clips, play, announcer)
        list.append(li)
        return { entry, li }
      })

      input.addEventListener('input', () => {
        let shown = 0
        for (const { entry, li } of rows) {
          li.hidden = !matches(entry, input.value)
          if (!li.hidden) shown++
        }
        count.textContent = countLabel(shown, input.value)
      })

      root.replaceChildren(form, count, list, announcer)
    } catch {
      rendered = undefined
      root.replaceChildren(el('p', 'The phrasebook is unavailable right now.'))
    }
  }

  function row(
    { item, german }: PhrasebookEntry,
    clips: ReadonlySet<string>,
    play: PlayAudio,
    announcer: HTMLElement,
  ): HTMLLIElement {
    const li = el('li')
    const text = el('div', undefined, 'phrasebook-text')
    // Compounds are split into their parts, each tappable for its English (#138).
    text.append(renderGermanWord(doc, item, 'phrasebook-de'))
    if (item.plural) {
      const plural = el('span', `Plural: `, 'phrasebook-detail')
      const form = el('span', item.plural)
      form.lang = 'de'
      plural.append(form)
      text.append(plural)
    }
    text.append(el('span', item.en.join('; '), 'phrasebook-en'))
    if (item.notes) text.append(el('span', item.notes, 'phrasebook-detail'))
    if (item.wordInfo) text.append(renderWordInfoDisclosure(doc, german, item.wordInfo))

    const actions = el('div', undefined, 'phrasebook-actions')
    if (item.audioId && clips.has(item.audioId)) {
      const listen = el('button', 'Play')
      listen.type = 'button'
      listen.setAttribute('aria-label', `Play: ${german}`)
      listen.addEventListener('click', () => play({ audioId: item.audioId, text: spokenForm(item) }))
      actions.append(listen)
    }
    const add = el('button', ADD, 'phrasebook-add')
    add.type = 'button'
    add.dataset.german = german
    setInDeck(add, german, false)
    add.addEventListener('click', async () => {
      if (add.getAttribute('aria-disabled') === 'true') return
      add.setAttribute('aria-disabled', 'true')
      try {
        await addToReview(await repo, item.id, now())
        setInDeck(add, german, true)
        announcer.textContent = `${german} added to review.`
      } catch {
        add.removeAttribute('aria-disabled')
        announcer.textContent = `Couldn’t add ${german} to review. Try again.`
      }
    })
    buttons.set(item.id, add)
    actions.append(add)

    li.append(text, actions)
    return li
  }

  return {
    async onScreen(screen) {
      if (screen !== SCREEN) return
      if (!rendered) rendered = render()
      await rendered
      try {
        await refreshDeck()
      } catch {
        // Keep the last known state; the next visit tries again.
      }
    },
  }
}
