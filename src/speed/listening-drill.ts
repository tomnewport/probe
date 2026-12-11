/**
 * Timed listening drill (Speed mode): the learner hears a rehearsal phrase and picks its
 * meaning from four options against a timer. The timer starts when the audio ends; the
 * phrase can be replayed, but the timer keeps running. Each answer is stored as an attempt
 * with its response time, and the drill shows the current streak and average response time.
 * When it ends, every phrase asked is listed for an untimed review: the German, its meaning,
 * and the learner's answer.
 */
import type { VocabItem } from '../content/schema'
import type { LearnerRepository, NewAttempt } from '../learner/repository'
import { germanForm } from '../learn/flashcards'
import { renderMultipleChoice, speakGerman, type PlayAudio } from '../learn/first-exposure'
import { normaliseAnswer } from '../learn/grading'
import { sharesVocabAnswer, vocabAnswers } from '../learn/vocab-answers'
import { setLessonProgress } from '../shell/lesson'

/** Options shown for each phrase, including the answer. */
export const LISTENING_OPTIONS = 4

/** `exerciseType` of the attempts the drill stores. */
export const LISTENING_EXERCISE = 'listening'

/** One phrase to hear, with its meaning and the options offered. */
export interface ListeningQuestion {
  itemId: string
  /** What is said: the German form, with the article for nouns. */
  text: string
  /** The item's audio clip, if it has one. */
  audioId?: string
  /** English options in the order shown, including `answer`. */
  options: readonly string[]
  /** The item's first English meaning. */
  answer: string
}

export interface ListeningQuestionOptions {
  /** More items whose meanings can be wrong options (e.g. all vocab in the bundle). */
  distractors?: readonly VocabItem[]
  /** Random source for picking and ordering options, injectable for tests. */
  random?: () => number
}

/** Fisher–Yates shuffle with an injectable random source. */
function shuffle<T>(values: readonly T[], random: () => number): T[] {
  const out = [...values]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * One question per item, in the order given. Each has `LISTENING_OPTIONS` options: the
 * item's first English meaning and three wrong ones taken from the other drill items and
 * `distractors`. To keep them plausible, wrong options come from items of the same part of
 * speech first (a phrase is offered other phrases' meanings), then from any item. A wrong
 * option is never one of the item's own meanings, nor the meaning of an item that shares
 * an accepted answer in either language (a synonym, which would also be right). Throws if
 * there aren't enough meanings to offer four options.
 */
export function buildListeningQuestions(
  items: readonly VocabItem[],
  opts: ListeningQuestionOptions = {},
): ListeningQuestion[] {
  const random = opts.random ?? Math.random
  const pool = [...items, ...(opts.distractors ?? [])]
  return items.map((item) => {
    const own = new Set(vocabAnswers(item, 'en').map(normaliseAnswer))
    const candidates = pool.filter((other) => other.id !== item.id && !sharesVocabAnswer(item, other))
    const same = shuffle(
      candidates.filter((c) => c.partOfSpeech === item.partOfSpeech),
      random,
    )
    const rest = shuffle(
      candidates.filter((c) => c.partOfSpeech !== item.partOfSpeech),
      random,
    )
    const wrong: string[] = []
    const used = new Set(own)
    for (const other of [...same, ...rest]) {
      if (wrong.length === LISTENING_OPTIONS - 1) break
      const meaning = other.en[0]
      if (used.has(normaliseAnswer(meaning))) continue
      used.add(normaliseAnswer(meaning))
      wrong.push(meaning)
    }
    if (wrong.length < LISTENING_OPTIONS - 1) {
      throw new Error(`Not enough other meanings for ${LISTENING_OPTIONS} options for ${item.id}`)
    }
    return {
      itemId: item.id,
      text: germanForm(item),
      audioId: item.audioId,
      options: shuffle([item.en[0], ...wrong], random),
      answer: item.en[0],
    }
  })
}

/** The streak and average shown during the drill. */
export interface DrillStats {
  answered: number
  correct: number
  /** Correct answers in a row, up to the latest answer. */
  streak: number
  /** Mean response time over every answer so far, or null before the first. */
  averageMs: number | null
}

/** Stats for a drill's answers so far, oldest first. */
export function drillStats(answers: readonly { correct: boolean; responseMs: number }[]): DrillStats {
  let streak = 0
  for (let i = answers.length - 1; i >= 0 && answers[i].correct; i--) streak++
  const total = answers.reduce((sum, a) => sum + a.responseMs, 0)
  return {
    answered: answers.length,
    correct: answers.filter((a) => a.correct).length,
    streak,
    averageMs: answers.length ? total / answers.length : null,
  }
}

/** Seconds to one decimal place, e.g. `1.4 s`. */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`
}

export interface ListeningAnswer {
  question: ListeningQuestion
  /** The option chosen. */
  choice: string
  correct: boolean
  /**
   * Milliseconds from the end of the audio to the answer (replays don't reset it); 0 if
   * the learner answered before the audio finished.
   */
  responseMs: number
}

export interface ListeningDrillOptions {
  /** The phrases to hear, in order; each is asked once. */
  items: readonly VocabItem[]
  /** More items for wrong options (e.g. all vocab in the bundle). */
  distractors?: readonly VocabItem[]
  /**
   * Plays a phrase (e.g. `createAudioPlayer(...)`). The timer starts when the promise it
   * returns settles; if it returns nothing, straight away. Defaults to speech synthesis.
   */
  playAudio?: PlayAudio
  /** Where each answer is stored as an attempt (`exerciseType: 'listening'`). */
  repo?: Pick<LearnerRepository, 'addAttempt'>
  /** Called after every answer. */
  onAnswer?: (answer: ListeningAnswer) => void
  /** Called once, after the last phrase. */
  onComplete?: (stats: DrillStats) => void
  /** Random source for options, injectable for tests. */
  random?: () => number
  /** Clock for response times, injectable for tests. Defaults to `performance.now`. */
  now?: () => number
  /** Wall clock (epoch ms) for the attempts' `at`, injectable for tests. */
  clock?: () => number
}

export interface ListeningDrill {
  root: HTMLElement
  questions: readonly ListeningQuestion[]
  stats(): DrillStats
  /** Stops the running timer, e.g. when the drill's screen is left. */
  destroy(): void
}

/** Keeps review heading ids unique when several drills are on one page. */
let reviewIds = 0

/** How often the visible timer updates. */
const TICK_MS = 100

/**
 * Renders a listening drill into `container`. For each phrase the audio plays, and the
 * timer starts when it has finished. "Listen again" replays it without resetting the timer.
 * A correct choice moves straight on; after a wrong one the answer and the German are shown
 * until Continue. The streak and average response time are shown throughout.
 */
export function renderListeningDrill(container: HTMLElement, opts: ListeningDrillOptions): ListeningDrill {
  if (opts.items.length === 0) throw new Error('A listening drill needs at least one phrase')
  const questions = buildListeningQuestions(opts.items, { distractors: opts.distractors, random: opts.random })
  const now = opts.now ?? (() => performance.now())
  const clock = opts.clock ?? Date.now
  const playAudio: PlayAudio = opts.playAudio ?? (({ text }) => speakGerman(text))
  const answers: ListeningAnswer[] = []

  const doc = container.ownerDocument
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
    const node = doc.createElement(tag)
    node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  const root = el('div', 'listening-drill')
  const progress = el('p', 'listening-drill-progress activity-progress')
  const statsLine = el('p', 'listening-drill-stats')
  const streakEl = el('span', 'listening-drill-streak')
  const averageEl = el('span', 'listening-drill-average')
  statsLine.append(streakEl, ' · ', averageEl)
  const card = el('div', 'listening-drill-card')
  const status = el('p', 'visually-hidden')
  status.setAttribute('role', 'status')
  root.append(progress, statsLine, card, status)
  container.append(root)

  let index = 0
  let interval: ReturnType<typeof setInterval> | undefined
  // Set by destroy(): a play still going then must not start a timer when it ends.
  let destroyed = false
  const stopTimer = () => {
    if (interval !== undefined) clearInterval(interval)
    interval = undefined
  }

  function showStats() {
    const s = drillStats(answers)
    streakEl.textContent = `Streak ${s.streak}`
    averageEl.textContent = `Average ${s.averageMs === null ? '–' : formatSeconds(s.averageMs)}`
  }

  function show() {
    stopTimer()
    showStats()
    const question = questions[index]
    if (!question) {
      progress.textContent = `${questions.length} of ${questions.length} phrases`
      setLessonProgress({ done: questions.length, total: questions.length })
      const s = drillStats(answers)
      root.dataset.complete = 'true'
      const done = el(
        'p',
        'listening-drill-done',
        `Drill complete: ${s.correct} of ${s.answered} correct, average ${formatSeconds(s.averageMs ?? 0)}.`,
      )
      done.tabIndex = -1
      card.replaceChildren(done, renderReview())
      done.focus()
      opts.onComplete?.(s)
      return
    }
    progress.textContent = `Phrase ${index + 1} of ${questions.length}`
    setLessonProgress({ done: index, total: questions.length })
    card.replaceChildren()

    const asked = index
    let startedAt: number | undefined
    let answered = false
    const timer = el('p', 'listening-drill-timer', 'Listening…')
    timer.setAttribute('role', 'timer')
    const startTimer = () => {
      if (destroyed || answered || asked !== index || startedAt !== undefined) return
      startedAt = now()
      timer.textContent = formatSeconds(0)
      root.dataset.timing = 'true'
      interval = setInterval(() => {
        if (startedAt !== undefined) timer.textContent = formatSeconds(now() - startedAt)
      }, TICK_MS)
    }
    // The timer starts when the latest play has finished. A play cut short by "Listen
    // again" settles early, so only the newest play's end may start it; once running,
    // later plays don't reset it.
    let plays = 0
    const play = () => {
      const n = ++plays
      void Promise.resolve(playAudio({ audioId: question.audioId, text: question.text }))
        .catch(() => undefined)
        .then(() => {
          if (n === plays) startTimer()
        })
    }
    delete root.dataset.timing

    const listen = el('button', 'listening-drill-listen', 'Listen again')
    listen.type = 'button'
    listen.addEventListener('click', play)
    card.append(timer, listen)

    const choice = renderMultipleChoice(card, {
      options: question.options,
      answer: question.answer,
      label: 'What does it mean?',
      lang: 'en',
      onResult: (result) => {
        answered = true
        stopTimer()
        const responseMs = startedAt === undefined ? 0 : Math.max(0, now() - startedAt)
        timer.textContent = formatSeconds(responseMs)
        const correct = result.outcome === 'correct'
        const answer: ListeningAnswer = { question, choice: result.input, correct, responseMs }
        answers.push(answer)
        record(question, result.input, correct, responseMs)
        opts.onAnswer?.(answer)
        showStats()
        if (correct) {
          const answer = doc.createElement('span')
          answer.lang = 'en'
          answer.textContent = question.answer
          status.replaceChildren('Correct: ', answer)
          index++
          show()
          return
        }
        status.textContent = ''
        const said = el('p', 'listening-drill-said', question.text)
        said.lang = 'de'
        const cont = el('button', 'listening-drill-continue', 'Continue')
        cont.type = 'button'
        cont.addEventListener('click', () => {
          if (asked !== index) return
          index++
          show()
        })
        card.append(said, cont)
        cont.focus()
      },
    })
    choice.buttons[0]?.focus()
    play()
  }

  /**
   * The untimed review shown with the result: every phrase asked, in session order, with its
   * German, its meaning, the learner's answer and whether it was right. Built only from the
   * answers already given, so reading it stores nothing and changes no stats.
   */
  function renderReview(): HTMLElement {
    const section = el('section', 'listening-drill-review')
    const heading = el('h3', 'listening-drill-review-title', 'Review the phrases')
    heading.id = `listening-drill-review-${reviewIds++}`
    section.setAttribute('aria-labelledby', heading.id)
    const list = el('ol', 'listening-drill-review-list')
    for (const { question, choice, correct } of answers) {
      const item = el('li', `listening-drill-review-item ${correct ? 'is-correct' : 'is-wrong'}`)
      const german = el('p', 'listening-drill-review-german', question.text)
      german.lang = 'de'
      const meaning = el('p', 'listening-drill-review-meaning', question.answer)
      meaning.lang = 'en'
      const yours = el('p', 'listening-drill-review-answer')
      const outcome = el('span', 'listening-drill-review-outcome', correct ? 'Correct' : 'Wrong')
      const chosen = doc.createElement('span')
      chosen.lang = 'en'
      chosen.textContent = choice
      yours.append(outcome, ': you chose ', chosen)
      item.append(german, meaning, yours)
      list.append(item)
    }
    section.append(heading, list)
    return section
  }

  function record(question: ListeningQuestion, choice: string, correct: boolean, responseMs: number) {
    if (!opts.repo) return
    const attempt: NewAttempt = {
      itemId: question.itemId,
      exerciseType: LISTENING_EXERCISE,
      correct,
      answer: choice,
      responseMs,
      at: clock(),
    }
    // A failed write must not stop the drill.
    opts.repo.addAttempt(attempt).catch(() => undefined)
  }

  show()
  const destroy = () => {
    destroyed = true
    stopTimer()
  }
  return { root, questions, stats: () => drillStats(answers), destroy }
}
