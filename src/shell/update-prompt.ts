import { isLessonActive, onLessonActiveChange } from './lesson'

/**
 * When a new version of the app is waiting, the shell offers a "Reload" prompt.
 * Reloading mid-lesson would lose the learner's place, so the prompt is held back
 * while a lesson is active and appears once the lesson ends. The new version is
 * only activated when the learner presses Reload.
 *
 * The prompt appears at a moment of its own choosing (often when a lesson ends), so
 * screen-reader users need to hear about it. Screen readers don't reliably announce a
 * live region that is itself un-hidden, so the announcement goes through a separate
 * `role="status"` element that is always in the DOM: its text is set when the prompt
 * appears and cleared when it hides, so each appearance is announced once.
 */
export interface UpdatePrompt {
  /** The service worker has a new version waiting. */
  needRefresh(): void
}

/** Where the prompt learns whether a lesson is active. Defaults to `./lesson`. */
export interface LessonState {
  isLessonActive(): boolean
  onLessonActiveChange(listener: (active: boolean) => void): void
}

export const UPDATE_ANNOUNCEMENT = 'New version available. Reload to update.'

export function createUpdatePrompt(
  box: HTMLElement,
  announcer: HTMLElement,
  lesson: LessonState = { isLessonActive, onLessonActiveChange },
): UpdatePrompt {
  let waiting = false
  let inLesson = lesson.isLessonActive()
  // Only toggles visibility: never moves focus, so it can't pull the learner out of what they're doing.
  const render = () => {
    const hidden = !waiting || inLesson
    box.hidden = hidden
    const text = hidden ? '' : UPDATE_ANNOUNCEMENT
    if (announcer.textContent !== text) announcer.textContent = text
  }
  lesson.onLessonActiveChange((active) => {
    inLesson = active
    render()
  })
  render()
  return {
    needRefresh() {
      waiting = true
      render()
    },
  }
}
