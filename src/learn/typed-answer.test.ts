// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCuePlayer } from '../feedback/cues'
import { ANSWER_DISPUTE_EVENT, type Verdict, afterCorrect, answerTiming, exactMatch, renderTypedAnswer, type Matcher, type TypedAnswerOptions, type TypedAnswerResult } from './typed-answer'

let container: HTMLElement
let results: TypedAnswerResult[]
beforeEach(() => {
  document.body.innerHTML = '<div id="c"></div>'
  container = document.getElementById('c') as HTMLElement
  results = []
})

const render = (opts: Partial<TypedAnswerOptions> = {}) =>
  renderTypedAnswer(container, {
    accepted: ['die Probe'],
    label: 'rehearsal',
    lang: 'de',
    onResult: (r) => results.push(r),
    ...opts,
  })

/** Types `text` one character at a time, firing an `input` event per keystroke. */
function type(input: HTMLInputElement, text: string) {
  for (const ch of text) {
    input.value += ch
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

const enter = (init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init })

describe('renderTypedAnswer', () => {
  it('turns off autocomplete, autocorrect, autocapitalize and spellcheck', () => {
    const { input } = render()
    expect(input.getAttribute('autocomplete')).toBe('off')
    expect(input.getAttribute('autocorrect')).toBe('off')
    expect(input.getAttribute('autocapitalize')).toBe('none')
    expect(input.getAttribute('spellcheck')).toBe('false')
    expect(input.type).toBe('text')
    expect(input.lang).toBe('de')
  })

  it('labels the field and has no Submit button', () => {
    const { root, input } = render()
    expect(root.querySelector('label')?.htmlFor).toBe(input.id)
    expect(root.querySelector('label')?.textContent).toBe('rehearsal')
    const buttons = [...root.querySelectorAll(':scope > button')].map((b) => b.textContent)
    expect(buttons).toEqual(["I don't know"])
    expect(root.querySelector('form')).toBeNull()
  })

  it('accepts on the keystroke that makes the answer correct', () => {
    const { input, root } = render()
    type(input, 'die Prob')
    expect(results).toEqual([])
    expect(input.readOnly).toBe(false)
    type(input, 'e')
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ outcome: 'correct', input: 'die Probe', answer: 'die Probe' })
    expect(input.readOnly).toBe(true)
    expect(input.disabled).toBe(false)
    expect(root.dataset.outcome).toBe('correct')
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Correct')
  })

  it('clears a field holding only punctuation', () => {
    const { input } = render({ accepted: ['Warten Sie bitte', 'Warten Sie bitte!'] })
    type(input, '!')
    expect(input.value).toBe('')
    type(input, '. Warten Sie bitte')
    expect(results[0]).toMatchObject({ outcome: 'correct', input: 'Warten Sie bitte' })
  })

  it('leaves text being edited unchanged, even with a leading space', () => {
    const { input } = render({ accepted: ['Warten Sie bitte', 'Warten Sie bitte!'] })
    type(input, 'Wartn Sie bitte')
    // The learner deletes the first word to retype it.
    input.value = ' Sie bitte'
    input.dispatchEvent(new Event('input'))
    expect(input.value).toBe(' Sie bitte')
    expect(results).toEqual([])
  })

  it('accepts a pasted answer', () => {
    const { input } = render()
    input.value = 'die Probe'
    input.dispatchEvent(new Event('input'))
    expect(results.map((r) => r.outcome)).toEqual(['correct'])
  })

  it('accepts any of several answers and reports which one matched', () => {
    const { input } = render({ accepted: ['rehearsal', 'trial'], lang: 'en' })
    type(input, 'trial')
    expect(results[0]).toMatchObject({ outcome: 'correct', answer: 'trial' })
  })

  it('reports once and ignores input after acceptance', () => {
    const { input, dontKnow } = render()
    type(input, 'die Probe')
    type(input, 'n')
    dontKnow.click()
    expect(results).toHaveLength(1)
  })

  it("reveals the answer when the learner chooses I don't know", () => {
    const { input, dontKnow, root } = render({ accepted: ['die Probe', 'Probe'] })
    type(input, 'die Pr')
    dontKnow.click()
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ outcome: 'revealed', input: 'die Pr', answer: 'die Probe' })
    const status = root.querySelector('[role="status"]')
    expect(status?.textContent).toBe('Answer: die Probe')
    expect(status?.querySelector('strong')?.lang).toBe('de')
    expect(input.readOnly).toBe(true)
    expect(dontKnow.hidden).toBe(true)
    // Typing the revealed answer afterwards does not count as correct.
    input.value = 'die Probe'
    input.dispatchEvent(new Event('input'))
    expect(results).toHaveLength(1)
  })

  it('measures response time from render', () => {
    let t = 1000
    const { input } = render({ now: () => t })
    t = 3500
    type(input, 'die Probe')
    expect(results[0].responseMs).toBe(2500)
  })

  it('uses a pluggable matcher for tolerance rules', () => {
    const seen: string[] = []
    const caseless: Matcher = (input, accepted) => {
      seen.push(input)
      return accepted.some((a) => a.toLowerCase() === input.trim().toLowerCase()) ? 'correct' : 'wrong'
    }
    const { input } = render({ matcher: caseless })
    type(input, 'DIE PROBE')
    expect(results[0]).toMatchObject({ outcome: 'correct', input: 'DIE PROBE', answer: 'die Probe' })
    expect(seen.at(-1)).toBe('DIE PROBE')
  })

  it('does not accept an "almost" verdict while typing', () => {
    const almost: Matcher = () => 'almost'
    const { input } = render({ matcher: almost })
    type(input, 'die Prbe')
    expect(results).toEqual([])
    expect(input.readOnly).toBe(false)
  })

  it('reports "wrong" and shows the answer when Enter commits a wrong answer', () => {
    const { input, root } = render({ accepted: ['die Probe', 'Probe'] })
    type(input, 'der Pro')
    input.dispatchEvent(enter())
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ outcome: 'wrong', input: 'der Pro', answer: 'die Probe' })
    expect(root.dataset.outcome).toBe('wrong')
    const status = root.querySelector('[role="status"]')
    expect(status?.textContent).toBe('Not quite. Answer: die Probe')
    expect(status?.querySelector('strong')?.lang).toBe('de')
    expect(input.readOnly).toBe(true)
    expect(input.disabled).toBe(false)
  })

  it('offers to dispute an answer that wasn’t accepted, however it ended (#269)', () => {
    const heard: unknown[] = []
    document.addEventListener(ANSWER_DISPUTE_EVENT, (e) => heard.push((e as CustomEvent).detail))
    for (const [typed, matcher] of [['Ausgang', (): Verdict => 'wrong'], ['Auftrit', (): Verdict => 'almost']] as const) {
      const host = document.createElement('div')
      document.body.append(host)
      const field = renderTypedAnswer(host, { accepted: ['Auftritt'], label: 'entrance', matcher, onResult: () => {} })
      expect(host.querySelector('.typed-answer-dispute')).toBeNull()
      field.input.value = typed
      field.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      host.querySelector<HTMLButtonElement>('.typed-answer-dispute')!.click()
      expect(heard.pop()).toEqual({ input: typed, answer: 'Auftritt' })
    }
    const host = document.createElement('div')
    renderTypedAnswer(host, { accepted: ['Auftritt'], label: 'entrance', onResult: () => {} }).dontKnow.click()
    expect(host.querySelector('.typed-answer-dispute')).toBeNull()
    // Probe's keyboard has no Enter, so a typed answer can end with "I don't know" too.
    const typed = renderTypedAnswer(host, { accepted: ['Auftritt'], label: 'entrance', onResult: () => {} })
    typed.input.value = 'Eingang'
    typed.dontKnow.click()
    expect(host.querySelector('.typed-answer-dispute')).not.toBeNull()
  })

  it('reports "almost" with the near-matched answer when Enter commits', () => {
    const almost: Matcher = (input, accepted) => (accepted.includes('Probe') ? 'almost' : 'wrong')
    const { input, root } = render({ accepted: ['die Probe', 'Probe'], matcher: almost })
    type(input, 'Prbe')
    input.dispatchEvent(enter())
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ outcome: 'almost', input: 'Prbe', answer: 'Probe' })
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Almost. Answer: Probe')
  })

  it('reports once when Enter is pressed again or after acceptance', () => {
    const { input, dontKnow } = render()
    type(input, 'die Probe')
    input.dispatchEvent(enter())
    input.dispatchEvent(enter())
    dontKnow.click()
    expect(results.map((r) => r.outcome)).toEqual(['correct'])
  })

  it('ignores Enter on an empty field and during composition', () => {
    const { input } = render()
    input.dispatchEvent(enter())
    type(input, '   ')
    input.dispatchEvent(enter())
    type(input, 'die Pr')
    input.dispatchEvent(enter({ isComposing: true }))
    expect(results).toEqual([])
    expect(input.readOnly).toBe(false)
  })

  it('grades with the shared rules by default', () => {
    const { input, root } = render({ accepted: ['der Pförtner'] })
    type(input, 'DER PFOERTNER')
    expect(results[0]).toMatchObject({ outcome: 'correct', answer: 'der Pförtner' })

    root.remove()
    const second = render({ accepted: ['der Pförtner'] })
    type(second.input, 'der Pförtnr')
    expect(results).toHaveLength(1)
    second.input.dispatchEvent(enter())
    expect(results[1]).toMatchObject({ outcome: 'almost', answer: 'der Pförtner' })
    expect(second.root.querySelector('[role="status"]')?.textContent).toBe('Almost. Answer: der Pförtner')

    const third = render({ accepted: ['der Pförtner'] })
    type(third.input, 'die Pförtner')
    third.input.dispatchEvent(enter())
    expect(results[2]).toMatchObject({ outcome: 'wrong' })
  })

  it('gives each field a unique id', () => {
    const a = render()
    const b = render()
    expect(a.input.id).not.toBe(b.input.id)
  })

  it('rejects an empty list of accepted answers', () => {
    expect(() => render({ accepted: [] })).toThrow()
  })
})

describe('exactMatch', () => {
  it('matches exactly, ignoring surrounding whitespace', () => {
    expect(exactMatch(' die Probe ', ['die Probe'])).toBe('correct')
    expect(exactMatch('die probe', ['die Probe'])).toBe('wrong')
    expect(exactMatch('Probe', ['die Probe', 'Probe'])).toBe('correct')
    expect(exactMatch('', ['die Probe'])).toBe('wrong')
  })

  describe('success feedback', () => {
    afterEach(() => setCuePlayer(null))

    it('chimes right or wrong, shows a hidden tick, and stays quiet on "I don\'t know"', () => {
      const cues: string[] = []
      setCuePlayer((cue) => cues.push(cue))
      const first = render()
      expect(first.root.querySelector('.typed-answer-tick')?.getAttribute('aria-hidden')).toBe('true')
      type(first.input, 'die Probe')
      expect(first.root.dataset.outcome).toBe('correct')
      const second = render()
      type(second.input, 'der Hund')
      second.input.dispatchEvent(enter())
      const third = render()
      third.dontKnow.click()
      expect(cues).toEqual(['correct', 'wrong'])
    })

    it('waits a moment after a correct answer before moving on, unless the card has gone', () => {
      vi.useFakeTimers()
      const pause = answerTiming.correctPauseMs
      answerTiming.correctPauseMs = 450
      try {
        const next = vi.fn()
        afterCorrect(container, next)
        vi.advanceTimersByTime(449)
        expect(next).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(next).toHaveBeenCalledTimes(1)
        const gone = vi.fn()
        afterCorrect(container, gone)
        container.remove()
        vi.runAllTimers()
        expect(gone).not.toHaveBeenCalled()
      } finally {
        answerTiming.correctPauseMs = pause
        vi.useRealTimers()
      }
    })
  })
})
