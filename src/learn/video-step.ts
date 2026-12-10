/**
 * A character video as a lesson step (#136): one post from the video feed, played with the feed's
 * square player under the lesson policy (untimed, replayable), its two questions asked one at a
 * time, then feedback on both and Continue. Answers are listening-comprehension attempts, kept
 * apart from typed recall: they are never scheduled for review, and they never like or defer the
 * post in the feed.
 */
import type { Attempt, NewAttempt } from '../learner/repository'
import type { VideoPost } from '../video-feed/model'
import type { PlayerHooks } from '../video-feed/play'
import { renderVideoPost, type VideoAnswer, type VideoPlayer } from '../video-feed/player'

/** `exerciseType` of a lesson video question's attempt; the item is `<post id>#q<n>` (n from 1), as in the feed. */
export const LESSON_VIDEO_EXERCISE = 'video-lesson-listening'

const questionItem = (postId: string, index: number) => `${postId}#q${index + 1}`

/** A lesson video answer as an attempt on its question. Lesson answering is untimed, so there is always a choice. */
export function lessonVideoAttempt(post: VideoPost, answer: VideoAnswer): NewAttempt {
  return {
    itemId: questionItem(post.id, answer.question),
    exerciseType: LESSON_VIDEO_EXERCISE,
    correct: answer.correct,
    ...(answer.choice === null ? {} : { answer: post.questions[answer.question].choices[answer.choice] }),
    responseMs: answer.responseMs,
    at: answer.at,
  }
}

/** Whether every question of the post has a lesson attempt among `attempts`. */
export function answeredInLesson(post: Pick<VideoPost, 'id' | 'questions'>, attempts: readonly Pick<Attempt, 'itemId' | 'exerciseType'>[]): boolean {
  const answered = new Set(attempts.filter((a) => a.exerciseType === LESSON_VIDEO_EXERCISE).map((a) => a.itemId))
  return post.questions.every((_, i) => answered.has(questionItem(post.id, i)))
}

export interface VideoStepOptions {
  root: HTMLElement
  /** The post, or undefined when it couldn't be loaded (the step then says so and lets the learner go on). */
  post: VideoPost | undefined
  base: string
  /**
   * The questions were answered on an earlier visit to this unfinished lesson: the video replays
   * without them and Continue is offered straight away, so earned progress isn't asked for again.
   */
  answered?: boolean
  /** Focus the step's heading when it appears (when it follows another step). */
  autofocus?: boolean
  now?: () => number
  playerOptions?: PlayerHooks
  /** Saves one answer; rejecting shows that it wasn't saved. */
  onAnswer(attempt: NewAttempt): Promise<void>
  /** The learner pressed Continue (or skipped a video that can't play). */
  onDone(): void
}

export interface VideoStep {
  /** Stops the video and removes the step, without calling `onDone`. */
  stop(): void
}

/** Appends the step to `root`; it removes itself when the learner continues. */
export function renderVideoStep(o: VideoStepOptions): VideoStep {
  const doc = o.root.ownerDocument
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  let player: VideoPlayer | undefined
  let stopped = false
  let done = false

  const section = el('section', undefined, 'lesson-video')
  const heading = el('h3', 'Character video', 'lesson-video-heading')
  heading.tabIndex = -1
  section.setAttribute('aria-label', 'Character video')
  const actions = el('div', undefined, 'lesson-video-actions')
  const finish = () => {
    if (stopped || done) return
    done = true
    player?.stop()
    section.remove()
    o.onDone()
  }
  const action = (label: string, onClick: () => void) => {
    const b = el('button', label)
    b.type = 'button'
    b.addEventListener('click', onClick)
    actions.append(b)
    return b
  }
  const continueButton = (label = 'Continue', focus = false) => {
    const b = action(label, finish)
    if (focus) b.focus({ preventScroll: true })
    return b
  }
  o.root.append(section)

  if (!o.post) {
    section.append(heading, el('p', 'This video isn’t available right now. You can go on with the lesson.', 'lesson-video-note'), actions)
    continueButton()
    if (o.autofocus) heading.focus()
    return {
      stop() {
        stopped = true
        section.remove()
      },
    }
  }
  const post = o.post

  const card = el('article', undefined, 'video-post')
  card.dataset.postId = post.id
  card.setAttribute('aria-label', `Post by @${post.username}`)
  const caption = el('p', post.caption, 'video-post-caption')
  caption.lang = 'de'
  const body = el('div', undefined, 'video-post-body')
  const feedback = el('div', undefined, 'lesson-video-feedback')
  card.append(el('h4', `@${post.username}`, 'video-post-user'), caption, body)
  section.append(heading, card, feedback, actions)
  if (o.autofocus) heading.focus()

  const showFeedback = (answers: readonly VideoAnswer[]) => {
    const right = answers.filter((a) => a.correct).length
    const summary = el('p', `${right} of ${answers.length} right.`, 'lesson-video-summary')
    summary.setAttribute('role', 'status')
    const list = el('ol', undefined, 'lesson-video-results')
    for (const answer of answers) {
      const question = post.questions[answer.question]
      const item = el('li')
      item.dataset.correct = String(answer.correct)
      const chosen = answer.choice === null ? 'No answer' : question.choices[answer.choice]
      item.append(
        el('p', question.prompt, 'lesson-video-prompt'),
        el('p', answer.correct ? `Right: ${chosen}` : `You chose: ${chosen}`),
      )
      if (!answer.correct) item.append(el('p', `Answer: ${question.choices[question.answerIndex]}`, 'lesson-video-answer'))
      list.append(item)
    }
    feedback.replaceChildren(summary, list, el('p', 'Replay the video to hear it again, then continue.', 'lesson-video-note'))
  }

  const play = () => {
    actions.replaceChildren()
    player = renderVideoPost({
      root: body,
      post,
      base: o.base,
      now: o.now,
      ...o.playerOptions,
      // Lesson policy: untimed, replayable; an earlier visit's answers make it a plain replay.
      mode: o.answered ? { kind: 'collection' } : { kind: 'lesson' },
      onAnswer: (answer) => o.onAnswer(lessonVideoAttempt(post, answer)),
      onComplete: (answers) => {
        if (stopped) return
        showFeedback(answers)
        continueButton('Continue', true)
      },
      onUnavailable: () => {
        if (stopped) return
        actions.replaceChildren()
        action('Retry video', () => {
          if (stopped) return
          player?.stop()
          play()
        })
        continueButton('Skip video')
      },
      onError: () => {
        if (stopped) return
        actions.replaceChildren()
        continueButton('Skip video')
      },
    })
    if (o.answered) {
      feedback.replaceChildren(el('p', 'You’ve answered this video’s questions. Watch it again, or continue.', 'lesson-video-note'))
      continueButton()
    }
  }
  play()

  return {
    stop() {
      stopped = true
      player?.stop()
      section.remove()
    },
  }
}
