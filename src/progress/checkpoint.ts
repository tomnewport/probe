/**
 * The checkpoint: a short break screen shown when a lesson ends, with the
 * lesson's result (correct answers, average response time), progress on today's
 * goal and the next lesson, plus a small reward (animation, chord and haptic
 * pulse) that respects the learner's sound and haptics settings.
 */
import type { Attempt, LearnerRepository, Progress } from '../learner/repository'
import { dueCount } from '../learner/scheduler'
import { actionLabel, routeHash, typeLabel, type SyllabusContent } from '../syllabus/syllabus'
import { readDailyMinutes } from '../today/goals'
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
  return { result: summariseAttempts(attempts), goal: plan.goal, nextLesson: plan.nextLesson }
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

/** Whether sound and haptic rewards are on. */
export interface RewardSettings {
  sound: boolean
  haptics: boolean
}

/** Setting keys for the sound and haptics toggles (the Settings UI comes with #17). */
export const SOUND_SETTING = 'sound'
export const HAPTICS_SETTING = 'haptics'

/** Reads the toggles. Each is on unless it has been stored as `false`. */
export async function loadRewardSettings(repo: Pick<LearnerRepository, 'getSetting'>): Promise<RewardSettings> {
  const [sound, haptics] = await Promise.all([repo.getSetting(SOUND_SETTING), repo.getSetting(HAPTICS_SETTING)])
  return { sound: sound !== false, haptics: haptics !== false }
}

/** The checkpoint's sound and haptic reward. */
export interface Rewards {
  /** A short chord, if sound is on and the browser can play it. */
  chord(): void
  /** A short vibration, if haptics are on and the device supports it. */
  pulse(): void
}

/** Major triad (C5, E5, G5), in Hz. */
export const CHORD_HZ: readonly number[] = [523.25, 659.25, 783.99]
export const CHORD_SECONDS = 0.6
/** Vibration pattern in ms: two short taps. */
export const PULSE_PATTERN: readonly number[] = [40, 60, 40]

type AudioContextLike = Pick<AudioContext, 'currentTime' | 'destination' | 'createOscillator' | 'createGain' | 'close'>

export interface RewardEnvironment {
  /** Creates an audio context, or is absent when Web Audio isn't available. */
  createAudioContext?: () => AudioContextLike
  /** `navigator.vibrate`, or absent when the Vibration API isn't available. */
  vibrate?: (pattern: number[]) => boolean
}

/** The browser's Web Audio and Vibration APIs, where they exist. */
export function browserRewardEnvironment(win: Window = window): RewardEnvironment {
  const Ctx = (win as Window & { AudioContext?: typeof AudioContext }).AudioContext
  const nav = win.navigator
  return {
    createAudioContext: Ctx ? () => new Ctx() : undefined,
    vibrate: typeof nav?.vibrate === 'function' ? (pattern) => nav.vibrate(pattern) : undefined,
  }
}

/**
 * Rewards that respect the toggles: each is a silent no-op when its toggle is
 * off or the browser lacks the API, and never throws.
 */
export function createRewards(settings: RewardSettings, env: RewardEnvironment): Rewards {
  return {
    chord() {
      if (!settings.sound || !env.createAudioContext) return
      try {
        const ctx = env.createAudioContext()
        const start = ctx.currentTime
        const end = start + CHORD_SECONDS
        const gain = ctx.createGain()
        gain.gain.setValueAtTime(0.0001, start)
        gain.gain.exponentialRampToValueAtTime(0.15, start + 0.02)
        gain.gain.exponentialRampToValueAtTime(0.0001, end)
        gain.connect(ctx.destination)
        let left = CHORD_HZ.length
        for (const hz of CHORD_HZ) {
          const osc = ctx.createOscillator()
          osc.type = 'sine'
          osc.frequency.value = hz
          osc.connect(gain)
          osc.onended = () => {
            if (--left === 0) void ctx.close()
          }
          osc.start(start)
          osc.stop(end)
        }
      } catch {
        // No sound is better than a broken checkpoint.
      }
    },
    pulse() {
      if (!settings.haptics || !env.vibrate) return
      try {
        env.vibrate([...PULSE_PATTERN])
      } catch {
        // As above.
      }
    },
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
 * goal and a one-tap link to the next lesson, then plays the chord and pulse.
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

  const { result, goal, nextLesson } = data
  const stats = el('dl', undefined, 'checkpoint-stats')
  const stat = (label: string, value: string, name: string) => {
    const div = el('div')
    div.dataset.stat = name
    div.append(el('dt', label), el('dd', value))
    stats.append(div)
  }
  stat('Correct', `${result.correct} of ${result.answered}`, 'correct')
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

  const next = el('section', undefined, 'checkpoint-next')
  const nextTitle = el('h3', 'Next lesson')
  nextTitle.id = 'checkpoint-next-title'
  next.setAttribute('aria-labelledby', nextTitle.id)
  if (nextLesson) {
    const { track, lesson, status } = nextLesson
    const action = el('a', actionLabel[status], 'checkpoint-action')
    action.href = routeHash(lesson.id)
    action.setAttribute('aria-label', `${actionLabel[status]}: ${lesson.title}`)
    next.append(
      nextTitle,
      el('p', lesson.title, 'checkpoint-next-lesson'),
      el('p', `${track.title} · ${typeLabel[lesson.type]}`, 'checkpoint-next-detail'),
      action,
    )
  } else {
    next.append(nextTitle, el('p', 'You’ve done every lesson in the course.'))
  }

  wrap.append(h2, stats, goalSection, next)
  root.replaceChildren(wrap)
  opts.rewards?.chord()
  opts.rewards?.pulse()
  return h2
}
