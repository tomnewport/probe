import type { LearnerRepository } from '../learner/repository'

const SETTING = 'letter-hints'
type SettingsRepository = Pick<LearnerRepository, 'getSetting' | 'setSetting'>

/** The hint preference applies to every typed answer, including a card already on screen. */
export async function mountLetterHintsSetting(
  input: HTMLInputElement,
  status: HTMLElement,
  repository: Promise<SettingsRepository>,
): Promise<void> {
  const update = (enabled: boolean) => {
    input.checked = enabled
    input.ownerDocument.documentElement.dataset.letterHints = enabled ? 'on' : 'off'
  }
  let repo: SettingsRepository | undefined
  try {
    repo = await repository
    update((await repo.getSetting(SETTING)) !== false)
  } catch {
    // The control still works for this session if storage is unavailable.
    update(true)
  }
  input.disabled = false
  input.addEventListener('change', async () => {
    const enabled = input.checked
    update(enabled)
    status.textContent = ''
    try {
      if (!repo) throw new Error('Settings storage is unavailable')
      await repo.setSetting(SETTING, enabled)
    } catch {
      if (input.checked === enabled) status.textContent = 'Could not save your choice for next time.'
    }
  })
}
