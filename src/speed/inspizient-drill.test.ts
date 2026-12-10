// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NewAttempt } from '../learner/repository'
import type { BackstageNoise, NoiseLevel } from './backstage-noise'
import { CALLER_ROLES, type CallQuestion } from './inspizient-calls'
import {
  CALL_WINDOW_MS,
  INSPIZIENT_EXERCISE,
  INSPIZIENT_OTHER_EXERCISE,
  MAX_CALL_MS,
  MIN_HEARD_MS,
  NEXT_CALL_MS,
  renderInspizientDrill,
  summarise,
} from './inspizient-drill'

const role = CALLER_ROLES[0]
const mine: CallQuestion = { lineId: 'weg-zur-buehne.call.buehne', de: 'Frau Neumann, bitte zur Bühne!', en: 'Ms Neumann to the stage, please!', forYou: true }
const other: CallQuestion = { lineId: 'inspizient.call.naumann-buehne', de: 'Frau Naumann, bitte zur Bühne!', en: 'Ms Naumann to the stage, please!', forYou: false }

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim()

function fakeNoise(level: NoiseLevel = 'busy') {
  const events: string[] = []
  let current = level
  const noise: BackstageNoise = {
    get level() {
      return current
    },
    setLevel: (l) => {
      current = l
      events.push(`level:${l}`)
    },
    play: () => events.push('play'),
    pause: () => events.push('pause'),
    stop: () => events.push('stop'),
  }
  return { noise, events }
}

/** Calls that "play" for `ms` of the fake clock each. */
function setup(calls: CallQuestion[], playMs = 1000) {
  // Fake timers fake Date too, so response times follow the timers.
  const now = () => Date.now()
  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)
  const played: string[] = []
  const playAudio = ({ text }: { text: string }) => {
    played.push(text)
    return new Promise<void>((resolve) => setTimeout(resolve, playMs))
  }
  const attempts: NewAttempt[] = []
  const repo = { addAttempt: async (a: NewAttempt) => (attempts.push(a), { ...a, id: 'x', updatedAt: 0 }) }
  const { noise, events } = fakeNoise()
  const complete = vi.fn()
  const container = document.createElement('div')
  document.body.append(container)
  const drill = renderInspizientDrill(container, { role, calls, playAudio, noise, repo, now, clock: () => 42, onComplete: complete })
  const button = (label: string) => [...container.querySelectorAll('button')].find((b) => text(b) === label && !b.hidden)
  return { container, drill, played, attempts, events, complete, advance, button }
}

describe('Inspizient call drill', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = ''
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows who the learner is, what to listen for and the noise levels before Start', () => {
    const { container, played, events, button } = setup([mine, other])
    expect(text(container.querySelector('.inspizient-you'))).toBe('You are Frau Neumann, a soloist.')
    const listen = [...container.querySelectorAll('.inspizient-listen-item')]
    expect(listen.map(text)).toEqual(['Frau Neumann', 'alle Solistinnen und Solisten', 'alle Mitwirkenden'])
    expect(listen.every((li) => (li as HTMLElement).lang === 'de')).toBe(true)
    const legend = container.querySelector('fieldset legend')
    expect(text(legend)).toBe('Backstage noise')
    const radios = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
    expect(radios.map((r) => r.value)).toEqual(['off', 'light', 'busy', 'loud'])
    expect(radios.find((r) => r.checked)!.value).toBe('busy')
    expect(document.activeElement).toBe(button('Start'))
    expect(button('That’s me!')).toBeUndefined()
    expect(played).toEqual([])
    expect(events).toEqual([])
  })

  it('changes the noise level when another is picked, before or during the round', async () => {
    const { container, events, button, advance } = setup([mine, other])
    const pick = (v: string) => {
      const r = container.querySelector<HTMLInputElement>(`input[value="${v}"]`)!
      r.checked = true
      r.dispatchEvent(new Event('change'))
    }
    pick('off')
    button('Start')!.click()
    await advance(100)
    pick('loud')
    expect(events).toEqual(['level:off', 'play', 'level:loud'])
  })

  it('a tap on the learner’s call is right, timed from the end of the call, and the next call follows', async () => {
    const { container, played, attempts, button, advance } = setup([mine, other])
    button('Start')!.click()
    expect(text(container.querySelector('.inspizient-progress'))).toBe('Call 1 of 2')
    expect(document.activeElement).toBe(button('That’s me!'))
    expect(played).toEqual([mine.de])
    await advance(1000) // the call ends
    await advance(700)
    button('That’s me!')!.click()
    expect(attempts).toEqual([
      { itemId: mine.lineId, exerciseType: INSPIZIENT_EXERCISE, correct: true, answer: 'tap', responseMs: 700, at: 42 },
    ])
    expect(text(container.querySelector('[role="status"]'))).toBe('Yes, that was your call. 0.7 s')
    await advance(NEXT_CALL_MS)
    expect(played).toEqual([mine.de, other.de])
    expect(text(container.querySelector('.inspizient-progress'))).toBe('Call 2 of 2')
  })

  it('a tap while the call is still playing counts as 0 ms', async () => {
    const { attempts, button, advance } = setup([mine])
    button('Start')!.click()
    await advance(400)
    button('That’s me!')!.click()
    expect(attempts[0]).toMatchObject({ correct: true, responseMs: 0 })
  })

  it('letting someone else’s call pass is right; it is stored as not timed', async () => {
    const { container, attempts, button, advance } = setup([other, mine])
    button('Start')!.click()
    await advance(1000)
    await advance(CALL_WINDOW_MS - 1)
    expect(attempts).toHaveLength(0)
    await advance(1)
    expect(attempts).toEqual([
      { itemId: other.lineId, exerciseType: INSPIZIENT_OTHER_EXERCISE, correct: true, answer: 'pass', responseMs: CALL_WINDOW_MS, at: 42 },
    ])
    expect(text(container.querySelector('[role="status"]'))).toBe('Not your call.')
  })

  it('a missed call of the learner’s is shown with its meaning until Continue, with the noise paused', async () => {
    const { container, attempts, events, button, advance, played } = setup([mine, other])
    button('Start')!.click()
    await advance(1000 + CALL_WINDOW_MS)
    expect(attempts[0]).toMatchObject({ exerciseType: INSPIZIENT_EXERCISE, correct: false, answer: 'pass' })
    expect(text(container.querySelector('.inspizient-verdict'))).toBe('That was your call! Ines called:')
    const said = container.querySelector<HTMLElement>('.inspizient-said')!
    expect(text(said)).toBe(`„${mine.de}“`)
    expect(said.lang).toBe('de')
    expect(text(container.querySelector('.inspizient-meaning'))).toBe(mine.en)
    expect(events.at(-1)).toBe('pause')
    expect(button('That’s me!')).toBeUndefined()
    const cont = button('Continue')!
    expect(document.activeElement).toBe(cont)
    await advance(10_000)
    expect(played).toHaveLength(1)
    cont.click()
    expect(played).toEqual([mine.de, other.de])
    expect(events.at(-1)).toBe('play')
    expect(document.activeElement).toBe(button('That’s me!'))
  })

  it('a tap on someone else’s call is wrong and says whose it was', async () => {
    const { container, attempts, button, advance } = setup([other, mine])
    button('Start')!.click()
    await advance(1200)
    button('That’s me!')!.click()
    expect(attempts[0]).toMatchObject({ exerciseType: INSPIZIENT_OTHER_EXERCISE, correct: false, answer: 'tap', responseMs: 200 })
    expect(text(container.querySelector('.inspizient-verdict'))).toBe('Not your call. Ines called:')
    expect(text(container.querySelector('.inspizient-said'))).toBe(`„${other.de}“`)
    // A second tap does nothing while the mistake is shown.
    expect(button('That’s me!')).toBeUndefined()
  })

  it('shows a call in writing when nothing could be played', async () => {
    const { container, button, advance } = setup([other, mine], 0)
    button('Start')!.click()
    await advance(0)
    expect(MIN_HEARD_MS).toBeGreaterThan(0)
    expect(text(container.querySelector('.inspizient-written'))).toBe(`The call couldn’t be played. Ines calls: „${other.de}“`)
  })

  it('opens the window after MAX_CALL_MS when a call never reports its end', async () => {
    const { attempts, button, advance } = setup([other], 60_000)
    button('Start')!.click()
    await advance(MAX_CALL_MS + CALL_WINDOW_MS)
    expect(attempts).toHaveLength(1)
    expect(attempts[0]).toMatchObject({ correct: true, answer: 'pass' })
  })

  it('ends with the result and every call for review, and stops the noise', async () => {
    const { container, button, advance, events, complete } = setup([mine, other])
    button('Start')!.click()
    await advance(1500)
    button('That’s me!')!.click()
    await advance(NEXT_CALL_MS)
    await advance(1000)
    button('That’s me!')!.click()
    button('Continue')!.click()
    expect(text(container.querySelector('.inspizient-done'))).toBe('Drill complete: 1 of 2 correct.')
    expect(document.activeElement).toBe(container.querySelector('.inspizient-done'))
    expect(text(container.querySelector('.inspizient-detail'))).toBe(
      'Your calls: caught 1 of 1, average 0.5 s. Tapped for someone else: 1.',
    )
    const review = container.querySelector('section.inspizient-review')!
    expect(text(container.querySelector(`#${review.getAttribute('aria-labelledby')}`))).toBe('Review the calls')
    const items = [...review.querySelectorAll('li')]
    expect(items.map((li) => text(li.querySelector('.inspizient-review-answer')))).toEqual([
      'Correct: you tapped',
      'Wrong: you tapped',
    ])
    expect(items.map((li) => text(li.querySelector('.inspizient-review-whose')))).toEqual(['Your call', 'Not your call'])
    expect(items[1].className).toContain('is-wrong')
    expect(events.at(-1)).toBe('stop')
    expect(container.querySelector('fieldset')!.hidden).toBe(true)
    expect(complete).toHaveBeenCalledOnce()
  })

  it('stops timers and noise when destroyed mid-call', async () => {
    const { drill, attempts, events, button, advance, played } = setup([mine, other])
    button('Start')!.click()
    drill.destroy()
    await advance(20_000)
    expect(attempts).toHaveLength(0)
    expect(played).toHaveLength(1)
    expect(events.at(-1)).toBe('stop')
  })
})

describe('summarise', () => {
  it('counts right answers, the learner’s calls caught and wrong taps', () => {
    expect(
      summarise([
        { question: mine, tapped: true, correct: true, responseMs: 400 },
        { question: mine, tapped: true, correct: true, responseMs: 800 },
        { question: mine, tapped: false, correct: false, responseMs: CALL_WINDOW_MS },
        { question: other, tapped: true, correct: false, responseMs: 100 },
        { question: other, tapped: false, correct: true, responseMs: CALL_WINDOW_MS },
      ]),
    ).toEqual({ calls: 5, correct: 3, forYou: 3, caught: 2, wrongTaps: 1, averageMs: 600 })
    expect(summarise([]).averageMs).toBeNull()
  })
})
