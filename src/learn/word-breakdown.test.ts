// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import type { VocabItem } from '../content/schema'
import { renderGermanWord } from './word-breakdown'

const probebuehne: VocabItem = {
  id: 'vocab.probebuehne',
  de: 'Probebühne',
  en: ['rehearsal stage'],
  partOfSpeech: 'noun',
  article: 'die',
  parts: [
    { de: 'Probe', en: 'rehearsal' },
    { de: 'bühne', en: 'stage' },
  ],
}
const takt: VocabItem = { id: 'vocab.takt', de: 'Takt', en: ['bar'], partOfSpeech: 'noun', article: 'der' }
const ausdrucksvoll: VocabItem = {
  id: 'vocab.ausdrucksvoll',
  de: 'ausdrucksvoll',
  en: ['expressive'],
  partOfSpeech: 'adjective',
  parts: [
    { de: 'ausdrucks', en: 'expression' },
    { de: 'voll', en: 'full' },
  ],
}

const parts = (word: HTMLElement) => [...word.querySelectorAll<HTMLButtonElement>('button.word-part')]
const tips = () => [...document.querySelectorAll('[role="tooltip"]')].map((t) => t.textContent)
const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

describe('renderGermanWord (#138)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('shows a word without parts as plain German, with its article', () => {
    const word = renderGermanWord(document, takt, 'x')
    expect(word.textContent).toBe('der Takt')
    expect(word.lang).toBe('de')
    expect(word.className).toBe('x')
    expect(parts(word)).toEqual([])
  })

  it('splits a compound into one underlined button per part, so the text is still the word', () => {
    const word = renderGermanWord(document, probebuehne)
    expect(word.textContent).toBe('die Probebühne')
    expect(word.classList.contains('word-breakdown')).toBe(true)
    expect(parts(word).map((b) => b.textContent)).toEqual(['Probe', 'bühne'])
    expect(parts(word).map((b) => b.getAttribute('aria-label'))).toEqual(['Probe, part of Probebühne', 'bühne, part of Probebühne'])
    expect(parts(word).every((b) => b.type === 'button' && b.getAttribute('aria-expanded') === 'false')).toBe(true)
    expect(renderGermanWord(document, ausdrucksvoll).textContent).toBe('ausdrucksvoll')
  })

  it('shows a part’s English in a tooltip when tapped, and hides it on a second tap', () => {
    const word = renderGermanWord(document, probebuehne)
    document.body.append(word)
    const [probe] = parts(word)
    click(probe)
    expect(tips()).toEqual(['rehearsal'])
    expect(probe.getAttribute('aria-expanded')).toBe('true')
    // Screen readers announce a name change on the focused button, so the English is in its name.
    expect(probe.getAttribute('aria-label')).toBe('Probe, part of Probebühne: rehearsal')
    const tip = document.getElementById(probe.getAttribute('aria-describedby')!)
    expect(tip?.getAttribute('role')).toBe('tooltip')
    expect(tip?.textContent).toBe('rehearsal')
    click(probe)
    expect(tips()).toEqual([])
    expect(probe.getAttribute('aria-expanded')).toBe('false')
    expect(probe.hasAttribute('aria-describedby')).toBe(false)
    expect(probe.getAttribute('aria-label')).toBe('Probe, part of Probebühne')
    expect(word.textContent).toBe('die Probebühne')
  })

  it('shows one tooltip at a time, and hides it on a tap elsewhere or Escape', () => {
    const word = renderGermanWord(document, probebuehne)
    const other = renderGermanWord(document, ausdrucksvoll)
    document.body.append(word, other)
    const [probe, buehne] = parts(word)
    click(probe)
    click(buehne)
    expect(tips()).toEqual(['stage'])
    expect(probe.getAttribute('aria-expanded')).toBe('false')
    expect(probe.getAttribute('aria-label')).toBe('Probe, part of Probebühne')
    expect(buehne.getAttribute('aria-label')).toBe('bühne, part of Probebühne: stage')
    click(parts(other)[1])
    expect(tips()).toEqual(['full'])
    click(document.body)
    expect(tips()).toEqual([])

    click(buehne)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(tips()).toEqual([])
    expect(buehne.getAttribute('aria-label')).toBe('bühne, part of Probebühne')
    expect(document.activeElement).toBe(buehne)
  })
})
