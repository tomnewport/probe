/**
 * When a new version of the app is waiting, the shell offers a "Reload" prompt.
 * Reloading mid-lesson would lose the learner's place, so the prompt is held back
 * while a lesson is active and appears once the lesson ends. The new version is
 * only activated when the learner presses Reload.
 */
export interface UpdatePrompt {
  /** The service worker has a new version waiting. */
  needRefresh(): void
  /** Lesson screens call this with true on start and false when the lesson ends or is left. */
  setLessonActive(active: boolean): void
}

export function createUpdatePrompt(box: HTMLElement): UpdatePrompt {
  let waiting = false
  let inLesson = false
  // Only toggles visibility: never moves focus, so it can't pull the learner out of what they're doing.
  const render = () => {
    box.hidden = !waiting || inLesson
  }
  render()
  return {
    needRefresh() {
      waiting = true
      render()
    },
    setLessonActive(active) {
      inLesson = active
      render()
    },
  }
}
