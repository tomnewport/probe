import type { VocabItem } from '../content/schema'

type WordInfo = NonNullable<VocabItem['wordInfo']>
let nextId = 0

/** An authored explanation for a German term, with an optional fact or usage tip. */
export function renderWordInfo(doc: Document, term: string, info: WordInfo): HTMLElement {
  const panel = doc.createElement('article')
  panel.className = 'word-info'
  const heading = doc.createElement('h3')
  heading.id = `word-info-term-${++nextId}`
  heading.lang = 'de'
  heading.textContent = term
  panel.setAttribute('aria-labelledby', heading.id)

  const explanation = doc.createElement('p')
  explanation.textContent = info.explanation
  panel.append(heading, explanation)
  if (info.fact) {
    const fact = doc.createElement('p')
    fact.className = 'word-info-fact'
    fact.textContent = info.fact
    panel.append(fact)
  }
  return panel
}

/** A learner can open the same card from practice feedback or the Phrasebook. */
export function renderWordInfoDisclosure(doc: Document, term: string, info: WordInfo): HTMLElement {
  const wrapper = doc.createElement('div')
  wrapper.className = 'word-info-disclosure'
  wrapper.setAttribute('role', 'group')
  wrapper.setAttribute('aria-label', 'Word information')
  const panel = renderWordInfo(doc, term, info)
  panel.id = `word-info-${nextId}`
  panel.hidden = true

  const button = doc.createElement('button')
  button.type = 'button'
  button.className = 'word-info-button'
  button.setAttribute('aria-label', `About ${term}`)
  button.setAttribute('aria-controls', panel.id)
  button.setAttribute('aria-expanded', 'false')
  const icon = doc.createElement('span')
  icon.setAttribute('aria-hidden', 'true')
  icon.textContent = 'i'
  button.append(icon)
  button.addEventListener('click', () => {
    panel.hidden = !panel.hidden
    button.setAttribute('aria-expanded', String(!panel.hidden))
  })

  wrapper.append(button, panel)
  return wrapper
}
