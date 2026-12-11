/**
 * Inspizient call drill (Speed mode, #37): Ines makes tannoy calls over backstage noise, and
 * the learner taps "That’s me!" only when the call is for them: their name or a group they
 * are in. The noise level can be chosen before and during the round. A call is answered by
 * tapping while it plays or within `CALL_WINDOW_MS` of its end; not tapping lets it pass.
 * Each call is stored as an attempt, and the round ends with a result and every call for review.
 */
import type { LearnerRepository, NewAttempt } from '../learner/repository'
import { speakGerman, type PlayAudio } from '../learn/first-exposure'
import { createBackstageNoise, NOISE_LEVELS, type BackstageNoise, type NoiseLevel } from './backstage-noise'
import type { CallerRole, CallQuestion } from './inspizient-calls'
import { formatSeconds } from './listening-drill'
import { setLessonProgress } from '../shell/lesson'

/** `exerciseType` of a call for the learner: a tap is right, letting it pass is a miss. */
export const INSPIZIENT_EXERCISE = 'inspizient-call'
/**
 * `exerciseType` of a call for someone else: letting it pass is right, a tap is wrong. Its
 * response time is just the wait, so it isn't counted in the Progress speed chart.
 */
export const INSPIZIENT_OTHER_EXERCISE = 'inspizient-call:other'

/** How long after a call ends the learner can still tap for it. */
export const CALL_WINDOW_MS = 3000
/** Pause between one call being settled (rightly) and the next. */
export const NEXT_CALL_MS = 1200
/** A call that "plays" for less than this wasn't heard (no clip and no speech): it is shown in writing. */
export const MIN_HEARD_MS = 300
/** A call still playing after this long is treated as finished (e.g. speech that never reports its end). */
export const MAX_CALL_MS = 10_000

export interface InspizientAnswer {
  question: CallQuestion
  tapped: boolean
  correct: boolean
  /** From the end of the call to the tap (0 if during it); the whole window when not tapped. */
  responseMs: number
}

export interface InspizientSummary {
  calls: number
  correct: number
  /** Calls for the learner, and how many of them they tapped. */
  forYou: number
  caught: number
  /** Taps on calls for someone else. */
  wrongTaps: number
  /** Mean time from the end of a call to a tap on one of the learner's calls, or null if none was caught. */
  averageMs: number | null
}

export function summarise(answers: readonly InspizientAnswer[]): InspizientSummary {
  const mine = answers.filter((a) => a.question.forYou)
  const caught = mine.filter((a) => a.tapped)
  return {
    calls: answers.length,
    correct: answers.filter((a) => a.correct).length,
    forYou: mine.length,
    caught: caught.length,
    wrongTaps: answers.filter((a) => a.tapped && !a.question.forYou).length,
    averageMs: caught.length ? caught.reduce((sum, a) => sum + a.responseMs, 0) / caught.length : null,
  }
}

export interface InspizientDrillOptions {
  role: CallerRole
  /** The calls, in the order they are made. */
  calls: readonly CallQuestion[]
  /** Plays a call; the window opens when its promise settles. Defaults to speech synthesis. */
  playAudio?: PlayAudio
  /** The backstage noise; the drill stops it when it ends or is destroyed. Defaults to Web Audio noise. */
  noise?: BackstageNoise
  /** Called when the learner picks another noise level. */
  onLevel?: (level: NoiseLevel) => void
  repo?: Pick<LearnerRepository, 'addAttempt'>
  onAnswer?: (answer: InspizientAnswer) => void
  onComplete?: (summary: InspizientSummary) => void
  /** Clock for response times, injectable for tests. Defaults to `performance.now`. */
  now?: () => number
  /** Wall clock (epoch ms) for the attempts' `at`. */
  clock?: () => number
}

export interface InspizientDrill {
  root: HTMLElement
  summary(): InspizientSummary
  destroy(): void
}

/** Keeps radio names and heading ids unique when several drills are on one page. */
let drillIds = 0

export function renderInspizientDrill(container: HTMLElement, opts: InspizientDrillOptions): InspizientDrill {
  if (opts.calls.length === 0) throw new Error('An Inspizient call drill needs at least one call')
  const { role, calls } = opts
  const now = opts.now ?? (() => performance.now())
  const clock = opts.clock ?? Date.now
  const playAudio: PlayAudio = opts.playAudio ?? (({ text }) => speakGerman(text))
  const noise = opts.noise ?? createBackstageNoise()
  const answers: InspizientAnswer[] = []
  const id = drillIds++

  const doc = container.ownerDocument
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
    const node = doc.createElement(tag)
    node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }
  const german = (tag: 'p' | 'li' | 'span', className: string, text: string) => {
    const node = el(tag, className, text)
    node.lang = 'de'
    return node
  }

  const root = el('div', 'inspizient-drill')

  const roleCard = el('div', 'inspizient-role')
  const listenFor = el('ul', 'inspizient-listen-for')
  listenFor.setAttribute('aria-label', 'Listen for')
  for (const words of role.listenFor) listenFor.append(german('li', 'inspizient-listen-item', words))
  const instructions = el(
    'p',
    'inspizient-instructions',
    'Ines calls people to the stage over the tannoy. Tap “That’s me!” only when she calls you or a group you’re in. Listen for:',
  )
  roleCard.append(el('p', 'inspizient-you', role.you), instructions, listenFor)

  const levels = el('fieldset', 'inspizient-noise')
  levels.append(el('legend', 'inspizient-noise-legend', 'Backstage noise'))
  for (const level of NOISE_LEVELS) {
    const label = el('label', 'inspizient-noise-level')
    const input = doc.createElement('input')
    input.type = 'radio'
    input.name = `inspizient-noise-${id}`
    input.value = level.id
    input.checked = level.id === noise.level
    input.addEventListener('change', () => {
      if (!input.checked) return
      noise.setLevel(level.id)
      opts.onLevel?.(level.id)
    })
    label.append(input, ` ${level.label}`)
    levels.append(label)
  }

  const progress = el('p', 'inspizient-progress activity-progress', `${calls.length} calls`)
  const start = el('button', 'inspizient-start', 'Start')
  start.type = 'button'
  const me = el('button', 'inspizient-me', 'That’s me!')
  me.type = 'button'
  me.hidden = true
  const card = el('div', 'inspizient-card')
  const status = el('p', 'inspizient-status')
  status.setAttribute('role', 'status')
  root.append(roleCard, levels, progress, start, me, card, status)
  container.append(root)

  let index = 0
  let destroyed = false
  // Whether the current call can still be answered.
  let live = false
  let endedAt: number | undefined
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const after = (ms: number, fn: () => void) => {
    const t = setTimeout(() => {
      timers.delete(t)
      fn()
    }, ms)
    timers.add(t)
    return t
  }
  const clearTimers = () => {
    for (const t of timers) clearTimeout(t)
    timers.clear()
  }

  function ask() {
    clearTimers()
    const question = calls[index]
    if (!question) return finish()
    const asked = index
    progress.textContent = `Call ${index + 1} of ${calls.length}`
    setLessonProgress({ done: index, total: calls.length })
    card.replaceChildren()
    me.hidden = false
    live = true
    endedAt = undefined
    noise.play()
    const startedAt = now()
    const ended = () => {
      if (destroyed || asked !== index || !live || endedAt !== undefined) return
      endedAt = now()
      if (endedAt - startedAt < MIN_HEARD_MS) {
        // Nothing could be played: the call is shown instead, so the drill can still be done.
        const written = el('p', 'inspizient-written', 'The call couldn’t be played. Ines calls: ')
        written.append(german('span', 'inspizient-written-call', `„${question.de}“`))
        card.replaceChildren(written)
      }
      after(CALL_WINDOW_MS, () => settle(false))
    }
    after(MAX_CALL_MS, ended)
    void Promise.resolve(playAudio({ audioId: question.audioId, text: question.de }))
      .catch(() => undefined)
      .then(ended)
  }

  function settle(tapped: boolean) {
    if (destroyed || !live) return
    live = false
    clearTimers()
    const question = calls[index]
    const responseMs = tapped ? (endedAt === undefined ? 0 : Math.max(0, now() - endedAt)) : CALL_WINDOW_MS
    const correct = tapped === question.forYou
    const answer: InspizientAnswer = { question, tapped, correct, responseMs }
    answers.push(answer)
    record(answer)
    opts.onAnswer?.(answer)
    const next = () => {
      index++
      ask()
    }
    if (correct) {
      status.textContent = tapped ? `Yes, that was your call. ${formatSeconds(responseMs)}` : 'Not your call.'
      after(NEXT_CALL_MS, next)
      return
    }
    // A mistake: the call is shown with its meaning until Continue, in quiet.
    noise.pause()
    me.hidden = true
    status.textContent = ''
    const verdict = el('p', 'inspizient-verdict', tapped ? 'Not your call. Ines called:' : 'That was your call! Ines called:')
    const said = german('p', 'inspizient-said', `„${question.de}“`)
    const meaning = el('p', 'inspizient-meaning', question.en)
    meaning.lang = 'en'
    const cont = el('button', 'inspizient-continue', 'Continue')
    cont.type = 'button'
    cont.addEventListener('click', () => {
      if (answers.length !== index + 1) return
      next()
      if (!me.hidden) me.focus()
    })
    card.replaceChildren(verdict, said, meaning, cont)
    cont.focus()
  }

  function finish() {
    live = false
    noise.stop()
    me.hidden = true
    levels.hidden = true
    progress.textContent = `${calls.length} of ${calls.length} calls`
    setLessonProgress({ done: calls.length, total: calls.length })
    root.dataset.complete = 'true'
    const s = summarise(answers)
    const done = el('p', 'inspizient-done', `Drill complete: ${s.correct} of ${s.calls} correct.`)
    done.tabIndex = -1
    const detail = el(
      'p',
      'inspizient-detail',
      `Your calls: caught ${s.caught} of ${s.forYou}` +
        (s.averageMs === null ? '.' : `, average ${formatSeconds(s.averageMs)}.`) +
        ` Tapped for someone else: ${s.wrongTaps}.`,
    )
    status.textContent = ''
    card.replaceChildren(done, detail, review())
    done.focus()
    opts.onComplete?.(s)
  }

  /** Every call made, in order, with its German, its meaning, whose it was and what the learner did. */
  function review(): HTMLElement {
    const section = el('section', 'inspizient-review')
    const heading = el('h3', 'inspizient-review-title', 'Review the calls')
    heading.id = `inspizient-review-${id}`
    section.setAttribute('aria-labelledby', heading.id)
    const list = el('ol', 'inspizient-review-list')
    for (const { question, tapped, correct } of answers) {
      const item = el('li', `inspizient-review-item ${correct ? 'is-correct' : 'is-wrong'}`)
      const meaning = el('p', 'inspizient-review-meaning', question.en)
      meaning.lang = 'en'
      const whose = el('p', 'inspizient-review-whose', question.forYou ? 'Your call' : 'Not your call')
      const outcome = el(
        'p',
        'inspizient-review-answer',
        `${correct ? 'Correct' : 'Wrong'}: you ${tapped ? 'tapped' : 'let it pass'}`,
      )
      item.append(german('p', 'inspizient-review-german', question.de), meaning, whose, outcome)
      list.append(item)
    }
    section.append(heading, list)
    return section
  }

  function record({ question, tapped, correct, responseMs }: InspizientAnswer) {
    if (!opts.repo) return
    const attempt: NewAttempt = {
      itemId: question.lineId,
      exerciseType: question.forYou ? INSPIZIENT_EXERCISE : INSPIZIENT_OTHER_EXERCISE,
      correct,
      answer: tapped ? 'tap' : 'pass',
      responseMs,
      at: clock(),
    }
    // A failed write must not stop the drill.
    opts.repo.addAttempt(attempt).catch(() => undefined)
  }

  start.addEventListener('click', () => {
    if (destroyed) return
    start.remove()
    // Once the round is going, the role and what to listen for stay; the explanation goes,
    // so "That’s me!" fits on a phone screen.
    instructions.hidden = true
    ask()
    me.focus()
  })
  me.addEventListener('click', () => settle(true))
  start.focus()

  return {
    root,
    summary: () => summarise(answers),
    destroy() {
      destroyed = true
      live = false
      clearTimers()
      noise.stop()
    },
  }
}
