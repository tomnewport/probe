// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VocabItem } from '../content/schema'
import type { NewAttempt } from '../learner/repository'
import {
  LISTENING_EXERCISE,
  LISTENING_OPTIONS,
  buildListeningQuestions,
  drillStats,
  formatSeconds,
  renderListeningDrill,
  type ListeningAnswer,
} from './listening-drill'

const phrase = (id: string, de: string, ...en: string[]): VocabItem => ({ id, de, en, partOfSpeech: 'phrase' })
const noun = (id: string, de: string, article: 'der' | 'die' | 'das', ...en: string[]): VocabItem => ({
  id,
  de,
  en,
  partOfSpeech: 'noun',
  article,
})

const phrases = [
  phrase('p.lauter', 'Noch einmal, bitte lauter', 'Once more, louder please'),
  phrase('p.takt', 'Ab Takt zwanzig', 'From bar twenty'),
  phrase('p.pause', 'Wir machen Pause', 'We are taking a break'),
  phrase('p.buehne', 'Alle auf die Bühne', 'Everyone on stage'),
  phrase('p.tempo', 'Etwas schneller', 'A bit faster'),
]
const nouns = [
  noun('n.pfoertner', 'Pförtner', 'der', 'stage doorman'),
  noun('n.probebuehne', 'Probebühne', 'die', 'rehearsal stage'),
  noun('n.kantine', 'Kantine', 'die', 'canteen'),
]

/** Random source that always picks the first remaining element (keeps order stable). */
const first = () => 0.999999

describe('buildListeningQuestions', () => {
  it(`offers ${LISTENING_OPTIONS} options including the answer, one question per item in order`, () => {
    const qs = buildListeningQuestions(phrases)
    expect(qs.map((q) => q.itemId)).toEqual(phrases.map((p) => p.id))
    for (const q of qs) {
      expect(q.options).toHaveLength(LISTENING_OPTIONS)
      expect(new Set(q.options).size).toBe(LISTENING_OPTIONS)
      expect(q.options).toContain(q.answer)
    }
    expect(qs[0]).toMatchObject({ text: 'Noch einmal, bitte lauter', answer: 'Once more, louder please' })
  })

  it('prefers distractors of the same part of speech (phrases for phrases)', () => {
    for (let i = 0; i < 20; i++) {
      const [q] = buildListeningQuestions([phrases[0]], { distractors: [...nouns, ...phrases.slice(1)] })
      const nounMeanings = nouns.map((n) => n.en[0])
      expect(q.options.some((o) => nounMeanings.includes(o))).toBe(false)
    }
  })

  it('falls back to other parts of speech when there are too few of the same', () => {
    const [q] = buildListeningQuestions([phrases[0]], { distractors: [phrases[1], ...nouns] })
    expect(q.options).toHaveLength(LISTENING_OPTIONS)
    expect(q.options).toContain('From bar twenty')
  })

  it("never offers the item's own meanings or a synonym's meaning as a wrong option", () => {
    const item = phrase('p.again', 'Noch mal', 'Again', 'Once more')
    const synonym = phrase('p.again2', 'Nochmal von vorn', 'once more', 'From the top')
    const dup = phrase('p.dup', 'Wieder', 'Again')
    const [q] = buildListeningQuestions([item], { distractors: [synonym, dup, ...phrases.slice(1, 4)] })
    expect(q.options.filter((o) => o !== 'Again')).toEqual(
      expect.not.arrayContaining(['Once more', 'once more', 'From the top']),
    )
    expect(q.options.filter((o) => o === 'Again')).toHaveLength(1)
  })

  it('does not repeat a meaning shared by two distractors', () => {
    const twin = phrase('p.takt2', 'Takt zwanzig', 'From bar twenty')
    const [q] = buildListeningQuestions([phrases[0]], { distractors: [phrases[1], twin, phrases[2], phrases[3]] })
    expect(new Set(q.options).size).toBe(LISTENING_OPTIONS)
  })

  it('excludes overlapping alternatives in either language while keeping the primary audio and answer', () => {
    const item: VocabItem = {
      ...phrase('p.wait', 'Warten Sie bitte', 'Please wait'),
      audioId: 'audio.wait',
      alternatives: { en: ['Hold on please'], de: ['Bitte warten Sie'] },
    }
    const english: VocabItem = { ...phrase('p.moment', 'Einen Moment bitte', 'One moment'), alternatives: { en: ['hold  ON please'] } }
    const german = phrase('p.stop', 'Bitte warten Sie', 'Stop a moment')
    const [question] = buildListeningQuestions([item], { distractors: [english, german, ...phrases.slice(1, 4)] })
    expect(question).toMatchObject({ text: 'Warten Sie bitte', audioId: 'audio.wait', answer: 'Please wait' })
    expect([...question.options].sort()).toEqual(['Please wait', ...phrases.slice(1, 4).map((p) => p.en[0])].sort())
  })

  it('compares English overlaps and duplicate choices with grading normalization', () => {
    const item = phrase('p.again', 'Noch mal', 'Again', 'Grüßen Sie ihn')
    const overlap = phrase('p.hello', 'Sagen Sie hallo', 'Say hello', 'GRUESSEN  Sie ihn')
    const twin = { ...phrases[1], id: 'p.twin', de: 'Takt zwanzig', en: [' FROM  bar twenty '] }
    const [question] = buildListeningQuestions([item], { distractors: [overlap, phrases[1], twin, phrases[2], phrases[3]], random: first })
    expect([...question.options].sort()).toEqual(['Again', ...phrases.slice(1, 4).map((p) => p.en[0])].sort())
  })

  it('uses the article for nouns', () => {
    const [q] = buildListeningQuestions([nouns[0]], { distractors: [...nouns.slice(1), phrases[0]] })
    expect(q.text).toBe('der Pförtner')
  })

  it('throws when there are not enough other meanings for four options', () => {
    expect(() => buildListeningQuestions(phrases.slice(0, 3))).toThrow()
  })
})

describe('drillStats', () => {
  it('counts the streak of correct answers up to the latest and averages every response time', () => {
    expect(drillStats([])).toEqual({ answered: 0, correct: 0, streak: 0, averageMs: null })
    expect(
      drillStats([
        { correct: true, responseMs: 1000 },
        { correct: false, responseMs: 3000 },
        { correct: true, responseMs: 800 },
        { correct: true, responseMs: 1200 },
      ]),
    ).toEqual({ answered: 4, correct: 3, streak: 2, averageMs: 1500 })
    expect(drillStats([{ correct: false, responseMs: 500 }]).streak).toBe(0)
  })

  it('formats seconds to one decimal place', () => {
    expect(formatSeconds(1449)).toBe('1.4 s')
    expect(formatSeconds(0)).toBe('0.0 s')
  })
})

describe('renderListeningDrill', () => {
  let container: HTMLElement
  let t: number
  let audioEnds: (() => void)[]
  let played: string[]
  let attempts: NewAttempt[]
  let answers: ListeningAnswer[]

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.append(container)
    t = 0
    audioEnds = []
    played = []
    attempts = []
    answers = []
  })
  afterEach(() => {
    container.remove()
    vi.useRealTimers()
  })

  const render = (items = phrases.slice(0, 4), extra: Partial<Parameters<typeof renderListeningDrill>[1]> = {}) =>
    renderListeningDrill(container, {
      items,
      distractors: phrases,
      random: first,
      now: () => t,
      clock: () => 1_700_000_000_000 + t,
      playAudio: ({ text }) => {
        played.push(text)
        return new Promise<void>((resolve) => audioEnds.push(resolve))
      },
      repo: {
        addAttempt: async (a) => {
          attempts.push(a)
          return { ...a, id: `a${attempts.length}`, updatedAt: 0 }
        },
      },
      onAnswer: (a) => answers.push(a),
      ...extra,
    })

  const q = (sel: string) => container.querySelector<HTMLElement>(sel)!
  const options = () => [...container.querySelectorAll<HTMLButtonElement>('.multiple-choice-option')]
  const choose = (text: string) => options().find((b) => b.textContent === text)!.click()
  const wrongOption = (answer: string) => options().find((b) => b.textContent !== answer)!.textContent!
  /** Lets the audio-ended promise chain run. */
  const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
  }

  it('plays the phrase without showing it, and offers four meanings', () => {
    const drill = render()
    expect(played).toEqual(['Noch einmal, bitte lauter'])
    expect(options()).toHaveLength(4)
    expect(container.textContent).not.toContain('Noch einmal, bitte lauter')
    expect(q('.listening-drill-progress').textContent).toBe('Phrase 1 of 4')
    expect(q('.listening-drill-timer').textContent).toBe('Listening…')
    drill.destroy()
  })

  it('starts the timer when the audio ends, not when it starts', async () => {
    render()
    t = 2500 // the audio takes 2.5 s
    audioEnds[0]()
    await flush()
    expect(q('.listening-drill-timer').textContent).toBe('0.0 s')
    t = 3700
    vi.advanceTimersByTime(100)
    expect(q('.listening-drill-timer').textContent).toBe('1.2 s')
    choose('Once more, louder please')
    expect(answers[0]).toMatchObject({ correct: true, responseMs: 1200 })
  })

  it('replays the phrase on "Listen again" while the timer keeps running', async () => {
    render()
    t = 1000
    audioEnds[0]()
    await flush()
    t = 1500
    q('.listening-drill-listen').click()
    expect(played).toHaveLength(2)
    t = 3000
    audioEnds[1]() // the replay ending must not restart the timer
    await flush()
    t = 3400
    choose('Once more, louder please')
    expect(answers[0].responseMs).toBe(2400)
  })

  it('waits for the replay to end when "Listen again" cuts the first play short', async () => {
    render()
    t = 500
    q('.listening-drill-listen').click()
    expect(played).toHaveLength(2)
    audioEnds[0]() // the superseded first play settles as the replay starts
    await flush()
    expect(q('.listening-drill-timer').textContent).toBe('Listening…')
    t = 3000
    audioEnds[1]()
    await flush()
    expect(q('.listening-drill-timer').textContent).toBe('0.0 s')
    t = 3600
    choose('Once more, louder please')
    expect(answers[0].responseMs).toBe(600)
  })

  it('starts no timer when destroyed before the audio ends', async () => {
    const drill = render()
    drill.destroy()
    audioEnds[0]()
    await flush()
    expect(q('.listening-drill-timer').textContent).toBe('Listening…')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('records 0 ms when the learner answers before the audio ends', async () => {
    render()
    t = 800
    choose('Once more, louder please')
    expect(answers[0].responseMs).toBe(0)
    audioEnds[0]()
    await flush()
    // The timer for the next phrase hasn't started: its audio is still playing.
    expect(q('.listening-drill-timer').textContent).toBe('Listening…')
  })

  it('stores each answer as a listening attempt with its response time', async () => {
    render()
    t = 1000
    audioEnds[0]()
    await flush()
    t = 1900
    choose('Once more, louder please')
    t = 2000
    audioEnds[1]()
    await flush()
    t = 4000
    const wrong = wrongOption('From bar twenty')
    choose(wrong)
    expect(attempts).toEqual([
      {
        itemId: 'p.lauter',
        exerciseType: LISTENING_EXERCISE,
        correct: true,
        answer: 'Once more, louder please',
        responseMs: 900,
        at: 1_700_000_001_900,
      },
      {
        itemId: 'p.takt',
        exerciseType: LISTENING_EXERCISE,
        correct: false,
        answer: wrong,
        responseMs: 2000,
        at: 1_700_000_004_000,
      },
    ])
  })

  it('shows the streak and average response time as the learner answers', async () => {
    render()
    const stats = () => q('.listening-drill-stats').textContent
    expect(stats()).toBe('Streak 0 · Average –')
    audioEnds[0]()
    await flush()
    t = 1000
    choose('Once more, louder please')
    expect(stats()).toBe('Streak 1 · Average 1.0 s')
    audioEnds[1]()
    await flush()
    t = 3000
    choose('From bar twenty')
    expect(stats()).toBe('Streak 2 · Average 1.5 s')
    audioEnds[2]()
    await flush()
    t = 3600
    choose(wrongOption('We are taking a break'))
    expect(stats()).toBe('Streak 0 · Average 1.2 s')
  })

  it('after a wrong answer shows the meaning and the German until Continue', async () => {
    render()
    audioEnds[0]()
    await flush()
    choose(wrongOption('Once more, louder please'))
    expect(q('.listening-drill-said').textContent).toBe('Noch einmal, bitte lauter')
    expect(q('.listening-drill-said').lang).toBe('de')
    expect(q('.multiple-choice-feedback').textContent).toContain('Once more, louder please')
    expect(q('.listening-drill-progress').textContent).toBe('Phrase 1 of 4')
    const cont = q('.listening-drill-continue')
    expect(document.activeElement).toBe(cont)
    cont.click()
    expect(q('.listening-drill-progress').textContent).toBe('Phrase 2 of 4')
    expect(played.at(-1)).toBe('Ab Takt zwanzig')
  })

  it('asks every phrase once, then reports the stats', async () => {
    const onComplete = vi.fn()
    const drill = render(phrases.slice(0, 4), { onComplete })
    for (const [i, item] of phrases.slice(0, 4).entries()) {
      audioEnds[i]()
      await flush()
      t += 1000
      choose(item.en[0])
    }
    expect(drill.root.dataset.complete).toBe('true')
    expect(onComplete).toHaveBeenCalledWith({ answered: 4, correct: 4, streak: 4, averageMs: 1000 })
    expect(q('.session-end-title').textContent).toBe('Drill complete')
    expect(q('.listening-drill-done').textContent).toBe('4 of 4 right · 1.0 s average')
  })

  describe('review at the end (#173)', () => {
    const items = phrases.slice(0, 4)
    const reviewItems = (sel = '.drill-review-all .drill-review-item') => [...container.querySelectorAll<HTMLElement>(sel)]
    const text = (li: HTMLElement, sel: string) => li.querySelector<HTMLElement>(sel)!.textContent

    /** Answers every phrase: right unless its index is in `wrong`, 1 s each. */
    const playAll = async (wrong: number[] = []) => {
      for (const [i, item] of items.entries()) {
        audioEnds[i]()
        await flush()
        t += 1000
        if (wrong.includes(i)) {
          choose(wrongOption(item.en[0]))
          q('.listening-drill-continue').click()
        } else {
          choose(item.en[0])
        }
      }
    }

    it('shows no review and no phrase text before the drill ends', async () => {
      render()
      audioEnds[0]()
      await flush()
      choose('Once more, louder please')
      expect(container.querySelector('.drill-review')).toBeNull()
      expect(container.textContent).not.toContain('Noch einmal, bitte lauter')
      expect(container.textContent).not.toContain('Ab Takt zwanzig')
    })

    it('lists the misses with what was chosen and a speaker, then every phrase in order', async () => {
      render()
      await playAll([1, 3])
      const review = q('.drill-review')
      expect(review.getAttribute('aria-labelledby')).toBe(review.querySelector('h4')!.id)
      expect(review.querySelector('h4')!.textContent).toBe('To go over')
      const missed = reviewItems('.drill-review > .drill-review-list .drill-review-item')
      expect(missed.map((li) => text(li, '.drill-review-german'))).toEqual([items[1].de, items[3].de])
      expect(missed.map((li) => text(li, '.drill-review-note'))).toEqual([1, 3].map((i) => `You chose: ${answers[i].choice}`))
      expect(answers[1].choice).not.toBe(items[1].en[0])
      played.length = 0
      missed[0].querySelector<HTMLElement>('.drill-review-listen')!.click()
      expect(played.at(-1)).toBe(items[1].de)
      expect(q('.drill-review-all summary').textContent).toBe('Show all 4 phrases')
      const lis = reviewItems()
      expect(lis.map((li) => text(li, '.drill-review-german'))).toEqual(items.map((p) => p.de))
      expect(lis.map((li) => text(li, '.drill-review-meaning'))).toEqual(items.map((p) => p.en[0]))
      expect(lis.map((li) => li.classList.contains('is-correct'))).toEqual([true, false, true, false])
      expect(lis[0].querySelector('.drill-review-german')!.getAttribute('lang')).toBe('de')
      expect(lis[0].querySelector('.drill-review-meaning')!.getAttribute('lang')).toBe('en')
    })

    it('lists every phrase of an all-correct session', async () => {
      render()
      await playAll()
      expect(q('.drill-review h4').textContent).toBe('All phrases right')
      const lis = reviewItems()
      expect(lis.map((li) => text(li, '.drill-review-german'))).toEqual(items.map((p) => p.de))
      expect(lis.map((li) => text(li, '.drill-review-meaning'))).toEqual(items.map((p) => p.en[0]))
      expect(lis.every((li) => li.classList.contains('is-correct'))).toBe(true)
    })

    it('stores no extra attempts and changes no results while the review is read', async () => {
      const onComplete = vi.fn()
      const drill = render(items, { onComplete })
      await playAll([2])
      await flush()
      const stats = drill.stats()
      const stored = [...attempts]
      expect(stored).toHaveLength(4)
      const done = q('.listening-drill-done').textContent
      // Untimed: time passes and the learner clicks around the review.
      t += 60_000
      vi.advanceTimersByTime(60_000)
      for (const li of reviewItems()) li.click()
      q('.drill-review').click()
      await flush()
      expect(attempts).toEqual(stored)
      expect(answers).toHaveLength(4)
      expect(drill.stats()).toEqual(stats)
      expect(q('.listening-drill-done').textContent).toBe(done)
      expect(onComplete).toHaveBeenCalledTimes(1)
      expect(played).toHaveLength(4)
    })
  })

  it('starts the timer straight away when the player returns nothing', async () => {
    render(phrases.slice(0, 4), { playAudio: () => {} })
    await flush()
    expect(q('.listening-drill-timer').textContent).toBe('0.0 s')
  })

  it('keeps going when storing an attempt fails', async () => {
    render(phrases.slice(0, 4), { repo: { addAttempt: () => Promise.reject(new Error('quota')) } })
    choose('Once more, louder please')
    await flush()
    expect(q('.listening-drill-progress').textContent).toBe('Phrase 2 of 4')
  })
})
