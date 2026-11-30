/**
 * Whether the learner is in the middle of a lesson. Lesson screens set it; the shell
 * reads it to hold back anything that would interrupt (such as the reload prompt).
 */
const changes = new EventTarget()
let active = false

export const isLessonActive = (): boolean => active

/** Call with true when a lesson starts and false when it ends or the learner leaves it. */
export function setLessonActive(value: boolean): void {
  if (value === active) return
  active = value
  changes.dispatchEvent(new Event('change'))
}

export function onLessonActiveChange(listener: (active: boolean) => void): void {
  changes.addEventListener('change', () => listener(active))
}
