import type { LearnerRepository } from '../learner/repository'
import { syncPracticeKeyboard } from '../learn/onscreen-keyboard'

const SETTING = 'practice-keyboard'
type SettingsRepository = Pick<LearnerRepository, 'getSetting' | 'setSetting'>

export async function mountKeyboardSetting(
  select: HTMLSelectElement,
  status: HTMLElement,
  repository: Promise<SettingsRepository>,
): Promise<void> {
  const doc = select.ownerDocument
  const update = (value: unknown) => {
    const preference = value === 'probe' ? 'probe' : 'device'
    select.value = preference
    doc.documentElement.dataset.practiceKeyboard = preference
    syncPracticeKeyboard(doc)
  }
  doc.defaultView?.matchMedia?.('(pointer: coarse)').addEventListener('change', () => syncPracticeKeyboard(doc))

  let repo: SettingsRepository | undefined
  try {
    repo = await repository
    update(await repo.getSetting(SETTING))
  } catch {
    update('device')
  }

  select.disabled = false
  select.addEventListener('change', async () => {
    const preference = select.value
    update(preference)
    status.textContent = ''
    try {
      if (!repo) throw new Error('Settings storage is unavailable')
      await repo.setSetting(SETTING, preference)
    } catch {
      if (select.value === preference) status.textContent = 'Could not save your choice for next time.'
    }
  })
}
