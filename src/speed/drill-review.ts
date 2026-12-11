/**
 * A finished drill's review, shared by the listening and Inspizient drills: the ones missed,
 * each with its German, its meaning, what the learner did and a speaker icon to hear it again;
 * every one asked under "Show all 10 phrases" (in session order, #173). With nothing missed, the
 * list is the review itself.
 */
export interface DrillReviewEntry {
  de: string
  en: string
  correct: boolean
  /** What the learner did, shown for a miss: "You chose Two bars before figure 12". */
  note: string
  /** Plays the German again; without it, no speaker icon. */
  play?: () => void
}

let ids = 0

/** A drill's one result line: "4 of 10 right · 2.2 s average" (no average without times). */
export function drillResultText(correct: number, answered: number, averageMs?: number | null): string {
  const time = averageMs === undefined || averageMs === null || Number.isNaN(averageMs) ? '' : ` · ${(averageMs / 1000).toFixed(1)} s average`
  return `${correct} of ${answered} right${time}`
}

export const SPEAKER_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></svg>'

/** `noun` is plural: "phrases", "calls". */
export function renderDrillReview(doc: Document, entries: readonly DrillReviewEntry[], noun: string): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
    const node = doc.createElement(tag)
    node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }
  const section = el('section', 'drill-review')
  const missed = entries.filter((e) => !e.correct)
  const heading = el('h4', 'drill-review-title', missed.length ? 'To go over' : `All ${noun} right`)
  heading.id = `drill-review-${ids++}`
  section.setAttribute('aria-labelledby', heading.id)

  const listOf = (shown: readonly DrillReviewEntry[]) => {
    const list = el('ol', 'drill-review-list')
    for (const entry of shown) {
      const item = el('li', `drill-review-item ${entry.correct ? 'is-correct' : 'is-wrong'}`)
      const text = el('div', 'drill-review-text')
      const german = el('p', 'drill-review-german', entry.de)
      german.lang = 'de'
      const meaning = el('p', 'drill-review-meaning', entry.en)
      meaning.lang = 'en'
      text.append(german, meaning)
      // A miss says what happened; a right answer is marked for screen readers only.
      text.append(entry.correct ? el('p', 'visually-hidden', 'Right') : el('p', 'drill-review-note', entry.note))
      item.append(text)
      if (entry.play) {
        const hear = el('button', 'flashcards-listen scene-replay drill-review-listen')
        hear.type = 'button'
        hear.setAttribute('aria-label', `Hear “${entry.de}”`)
        hear.title = 'Hear it'
        hear.innerHTML = SPEAKER_ICON
        hear.addEventListener('click', entry.play)
        item.append(hear)
      }
      list.append(item)
    }
    return list
  }

  section.append(heading)
  if (missed.length) section.append(listOf(missed))
  if (missed.length === 0 || missed.length < entries.length) {
    const all = el('details', 'drill-review-all')
    all.append(el('summary', 'drill-review-all-summary', `Show all ${entries.length} ${noun}`), listOf(entries))
    section.append(all)
  }
  return section
}
