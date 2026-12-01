import type { LearnerRepository } from '../learner/repository'
import { DAILY_MINUTES_OPTIONS, DAILY_MINUTES_SETTING, readDailyMinutes } from './goals'

/**
 * The Settings control for daily practice minutes: fills `select` with the
 * choices in `DAILY_MINUTES_OPTIONS`, shows the stored value (or the default)
 * and stores each change. A stored value that isn't one of the choices is kept
 * and shown as an extra option. If learner storage can't be opened the control
 * stays disabled. Today reads the setting each time it renders.
 */
export async function mountDailyMinutesSetting(
  select: HTMLSelectElement,
  repo: Promise<Pick<LearnerRepository, 'getSetting' | 'setSetting'>>,
): Promise<void> {
  const doc = select.ownerDocument
  const option = (minutes: number) => {
    const o = doc.createElement('option')
    o.value = String(minutes)
    o.textContent = `${minutes} minutes`
    return o
  }
  select.disabled = true
  let learner: Pick<LearnerRepository, 'getSetting' | 'setSetting'>
  let current: number
  try {
    learner = await repo
    current = await readDailyMinutes(learner)
  } catch {
    return // Storage is unavailable: leave the control disabled.
  }
  const choices = [...new Set<number>([...DAILY_MINUTES_OPTIONS, current])].sort((a, b) => a - b)
  select.replaceChildren(...choices.map(option))
  select.value = String(current)
  select.disabled = false
  let stored = current
  select.addEventListener('change', () => {
    const value = Number(select.value)
    learner.setSetting(DAILY_MINUTES_SETTING, value).then(
      () => {
        stored = value
      },
      () => {
        // Not stored: show the value that is, unless the learner has picked another since.
        if (Number(select.value) === value) select.value = String(stored)
      },
    )
  })
}
