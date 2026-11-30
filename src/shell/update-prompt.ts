import { isLessonActive, onLessonActiveChange } from './lesson'

/**
 * When a new version of the app is waiting, the shell offers a "Reload" prompt.
 * Reloading mid-lesson would lose the learner's place, so the prompt is held back
 * while a lesson is active and appears once the lesson ends. The new version is
 * only activated when the learner presses Reload.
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

export function createUpdatePrompt(
  box: HTMLElement,
  lesson: LessonState = { isLessonActive, onLessonActiveChange },
): UpdatePrompt {
  let waiting = false
  let inLesson = lesson.isLessonActive()
  // Only toggles visibility: never moves focus, so it can't pull the learner out of what they're doing.
  const render = () => {
    box.hidden = !waiting || inLesson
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
