import type { VocabItem } from '../content/schema'
import { germanForm } from './german-form'

/**
 * A vocab item's German in the Phrasebook, a score marking's card or after scoring: nouns
 * with their article, and a compound word (one with `parts`) split into its parts. Each part has
 * its own thick underline and is a button; tapping it shows a small tooltip with that part's
 * English, and tapping it again, another part, anywhere else or pressing Escape hides it.
 *
 * Keep the parts hidden before scoring. The tooltip only exists while it is shown.
 * A practice session can abort its reveal to close the tooltip when moving to another card.
 */
export function renderGermanWord(doc: Document, item: VocabItem, className?: string, signal?: AbortSignal): HTMLSpanElement {
  const word = doc.createElement('span')
  word.lang = 'de'
  if (className) word.className = className
  if (!item.parts) {
    word.textContent = germanForm(item)
    return word
  }
  word.classList.add('word-breakdown')
  if (item.partOfSpeech === 'noun' && item.article) word.append(`${item.article} `)

  let open: { button: HTMLButtonElement; tip: HTMLElement; label: string } | undefined
  const onDocClick = (e: Event) => {
    if (open && !open.button.contains(e.target as Node)) close()
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      const { button } = open
      close()
      button.focus()
    }
  }
  function close() {
    if (!open) return
    open.button.setAttribute('aria-expanded', 'false')
    open.button.setAttribute('aria-label', open.label)
    open.button.removeAttribute('aria-describedby')
    open.tip.remove()
    open = undefined
    doc.removeEventListener('click', onDocClick, true)
    doc.removeEventListener('keydown', onKey)
  }

  signal?.addEventListener('abort', close, { once: true })

  item.parts.forEach((part, i) => {
    const wrap = doc.createElement('span')
    wrap.className = 'word-part-wrap'
    const button = doc.createElement('button')
    button.type = 'button'
    button.className = 'word-part'
    button.textContent = part.de
    // The name starts with the visible text (WCAG 2.5.3), then says which word it is part of.
    const label = `${part.de}, part of ${item.de}`
    button.setAttribute('aria-label', label)
    button.setAttribute('aria-expanded', 'false')
    button.addEventListener('click', () => {
      if (signal?.aborted) return
      const wasOpen = open?.button === button
      close()
      if (wasOpen) return
      const tip = doc.createElement('span')
      tip.className = 'word-part-tip'
      tip.id = `word-part-tip-${item.id.replace(/[^a-z0-9]+/g, '-')}-${i}`
      tip.setAttribute('role', 'tooltip')
      tip.lang = 'en'
      tip.textContent = part.en
      wrap.append(tip)
      button.setAttribute('aria-expanded', 'true')
      button.setAttribute('aria-describedby', tip.id)
      // A description change on the focused button isn't announced, but a name change is: while
      // the tooltip is open the name ends with the part's English, so screen readers read it.
      button.setAttribute('aria-label', `${label}: ${part.en}`)
      open = { button, tip, label }
      doc.addEventListener('click', onDocClick, true)
      doc.addEventListener('keydown', onKey)
    })
    wrap.append(button)
    word.append(wrap)
  })
  return word
}
