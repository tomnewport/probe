/**
 * The checkpoint: a short break screen shown when a lesson ends, with the
 * lesson's result (correct answers, average response time), progress on today's
 * goal and the next lesson, plus a small reward (animation, chord, haptic pulse
 * and an optional spoken line) that respects the learner's sound and haptics
 * settings. The character reward scene is in `reward.ts`.
 */
import type { Feedback } from '../feedback/feedback'
import type { PlayPrompt } from '../learn/conversation'
import type { Attempt, LearnerRepository, Progress } from '../learner/repository'
import { dueCount } from '../learner/scheduler'
import { actionLabel, routeHash, typeLabel, type SyllabusContent } from '../syllabus/syllabus'
import { readDailyMinutes } from '../today/goals'
import { goalAction, goalActionView, type GoalAction } from '../today/next-action'
import { planToday, type GoalInputs, type NextLesson, type TodayGoal } from '../today/plan'

export interface LessonResult {
  /** Answers that were correct. */
  correct: number
  /** Every answer given in the lesson, right or wrong. */
  answered: number
  /** Mean response time in ms, or null when nothing was answered. */
  averageMs: number | null
}

export interface CheckpointData {
  result: LessonResult
  goal: TodayGoal
  /** The next unfinished part of today's goal (#175); null once the goal is reached. */
  goalAction: GoalAction | null
  /** Null when every lesson in the course is completed. */
  nextLesson: NextLesson | null
}

/** Correct count and average response time over a lesson's attempts. */
export function summariseAttempts(attempts: readonly Pick<Attempt, 'correct' | 'responseMs'>[]): LessonResult {
  const correct = attempts.filter((a) => a.correct).length
  const total = attempts.reduce((sum, a) => sum + a.responseMs, 0)
  return { correct, answered: attempts.length, averageMs: attempts.length ? total / attempts.length : null }
}

/**
 * Everything the checkpoint shows. `progress` should already include the lesson
 * just finished as completed, so it counts toward today's goal and isn't offered
 * as the next lesson. `now` is epoch ms; nothing here reads the clock.
 * `goalInputs` size and measure the goal as on the Today screen.
 */
export function buildCheckpoint(
  content: SyllabusContent,
  progress: readonly Pick<Progress, 'id' | 'status' | 'completedAt'>[],
  reviewsDue: number,
  attempts: readonly Pick<Attempt, 'correct' | 'responseMs'>[],
  now: number,
  goalInputs: GoalInputs = {},
): CheckpointData {
  const plan = planToday(content, progress, reviewsDue, now, goalInputs)
  return { result: summariseAttempts(attempts), goal: plan.goal, goalAction: goalAction(plan), nextLesson: plan.nextLesson }
}

export type CheckpointRepository = Pick<LearnerRepository, 'listProgress' | 'listDueReviews' | 'getSetting'>

/** Reads the progress, reviews due and daily minutes, then builds the checkpoint for a lesson's attempts. */
export async function loadCheckpoint(
  content: SyllabusContent,
  repo: CheckpointRepository,
  attempts: readonly Pick<Attempt, 'correct' | 'responseMs'>[],
  now: number,
): Promise<CheckpointData> {
  const [progress, due, dailyMinutes] = await Promise.all([repo.listProgress(), dueCount(repo, now), readDailyMinutes(repo)])
  return buildCheckpoint(content, progress, due, attempts, now, { dailyMinutes })
}

/** The checkpoint's sound and haptic reward. */
export interface Rewards {
  /** A short chord, if sound is on and the browser can play it. */
  chord(): void
  /** A short vibration, if haptics are on and the device supports it. */
  pulse(): void
  /** Speaks a character's reward line in their voice (#109), if sound is on. */
  line?(line: { audioId?: string; text: string }): void
  /** Stops a reward line that is still playing. */
  stop?(): void
}

/** How reward lines are spoken: a prompt player (clip in the character's voice, else speech) and the sound toggle. */
export interface RewardVoice {
  play: PlayPrompt
  /** Whether sound is on now; read on every line. */
  enabled(): boolean
}

/** Major triad (C5, E5, G5), in Hz. */
export const CHORD_HZ: readonly number[] = [523.25, 659.25, 783.99]
export const CHORD_SECONDS = 0.6
/** Vibration pattern in ms: two short taps. */
export const PULSE_PATTERN: readonly number[] = [40, 60, 40]

/**
 * The checkpoint's rewards, played through the shared haptics and sound helper,
 * so they follow the Sound and Haptics toggles and are silent no-ops where the
 * browser lacks the API.
 */
export function createRewards(feedback: Feedback, voice?: RewardVoice): Rewards {
  return {
    chord: () => feedback.sound({ frequencies: CHORD_HZ, seconds: CHORD_SECONDS }),
    pulse: () => feedback.vibrate(PULSE_PATTERN),
    line(line) {
      if (!voice?.enabled()) return
      try {
        void voice.play(line).catch(() => undefined)
      } catch {
        // A reward line that can't play is simply not heard.
      }
    },
    stop: () => voice?.play.stop?.(),
  }
}

/** Average response time in seconds, e.g. `2.4 s`. */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`
}

export interface CheckpointOptions {
  /** Played once when the checkpoint is shown. */
  rewards?: Rewards
}

/**
 * Renders the checkpoint into `root`: a heading, the lesson's result, today's
 * goal with a button for its next unfinished part, and the next lesson (with a
 * one-tap link, unless the goal's button already opens it), then plays the chord and pulse.
 * The entrance animation is CSS (`.checkpoint`), off under reduced motion.
 * Returns the heading, for the caller to focus.
 */
export function renderCheckpoint(root: HTMLElement, data: CheckpointData, opts: CheckpointOptions = {}): HTMLElement {
  const doc = root.ownerDocument
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }

  const wrap = el('div', undefined, 'checkpoint')
  const h2 = el('h2', 'Lesson complete')
  h2.tabIndex = -1

  const { result, goal, goalAction: action, nextLesson } = data
  const stats = el('dl', undefined, 'checkpoint-stats')
  const stat = (label: string, value: string, name: string) => {
    const div = el('div')
    div.dataset.stat = name
    div.append(el('dt', label), el('dd', value))
    stats.append(div)
  }
  // A lesson with nothing to answer (a score lesson) shows a dash, not "0 of 0".
  stat('Correct', result.answered === 0 ? '–' : `${result.correct} of ${result.answered}`, 'correct')
  stat('Average time', result.averageMs === null ? '–' : formatSeconds(result.averageMs), 'average')

  const goalSection = el('section', undefined, 'checkpoint-goal')
  const goalTitle = el('h3', 'Today’s goal')
  goalTitle.id = 'checkpoint-goal-title'
  goalSection.setAttribute('aria-labelledby', goalTitle.id)
  const bar = el('progress')
  // The figures are in the text; the bar is decoration.
  bar.max = goal.total
  bar.value = goal.done
  bar.setAttribute('aria-hidden', 'true')
  goalSection.append(
    goalTitle,
    el('p', goal.done === goal.total ? 'Goal reached' : `${goal.done} of ${goal.total} done`, 'checkpoint-goal-summary'),
    bar,
  )
  // #175: the next part of the goal, directly under it.
  if (action) goalSection.append(goalActionView(doc, action, 'checkpoint-goal-next'))

  const next = el('section', undefined, 'checkpoint-next')
  const nextTitle = el('h3', 'Next lesson')
  nextTitle.id = 'checkpoint-next-title'
  next.setAttribute('aria-labelledby', nextTitle.id)
  if (nextLesson) {
    const { track, lesson, status } = nextLesson
    next.append(
      nextTitle,
      el('p', lesson.title, 'checkpoint-next-lesson'),
      el('p', `${track.title} · ${typeLabel[lesson.type]}`, 'checkpoint-next-detail'),
    )
    // The goal's button already opens this lesson: one way in, not two.
    if (action?.href !== routeHash(lesson.id)) {
      // Secondary beside the goal's button, so the goal's next step stands out.
      const link = el('a', actionLabel[status], action ? 'checkpoint-action checkpoint-action-secondary' : 'checkpoint-action')
      link.href = routeHash(lesson.id)
      link.setAttribute('aria-label', `${actionLabel[status]}: ${lesson.title}`)
      next.append(link)
    }
  } else {
    next.append(nextTitle, el('p', 'You’ve done every lesson in the course.'))
  }

  wrap.append(h2, stats, goalSection, next)
  root.replaceChildren(wrap)
  opts.rewards?.chord()
  opts.rewards?.pulse()
  return h2
}
