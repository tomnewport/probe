// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import type { SettingValue } from '../learner/repository'
import { mountDailyMinutesSetting } from './daily-minutes-setting'

class Settings {
  values = new Map<string, SettingValue>()
  async getSetting(key: string) {
    return this.values.get(key)
  }
  async setSetting(key: string, value: SettingValue) {
    this.values.set(key, value)
    return { id: key, value, updatedAt: 1 }
  }
}

const options = (select: HTMLSelectElement) => [...select.options].map((o) => o.textContent)

describe('daily minutes setting', () => {
  let select: HTMLSelectElement
  beforeEach(() => {
    document.body.innerHTML = '<label for="m">Minutes a day</label><select id="m"></select>'
    select = document.querySelector('select')!
  })

  it('offers the choices with the default selected, and stores a change', async () => {
    const repo = new Settings()
    await mountDailyMinutesSetting(select, Promise.resolve(repo))
    expect(options(select)).toEqual(['15 minutes', '30 minutes', '45 minutes', '60 minutes'])
    expect(select.value).toBe('30')
    expect(select.disabled).toBe(false)
    expect(select.labels?.[0]?.textContent).toBe('Minutes a day')

    select.value = '60'
    select.dispatchEvent(new Event('change'))
    await Promise.resolve()
    expect(repo.values.get('dailyMinutes')).toBe(60)
  })

  it('shows a stored value, adding it if it isn’t one of the choices', async () => {
    const repo = new Settings()
    repo.values.set('dailyMinutes', 20)
    await mountDailyMinutesSetting(select, Promise.resolve(repo))
    expect(options(select)).toEqual(['15 minutes', '20 minutes', '30 minutes', '45 minutes', '60 minutes'])
    expect(select.value).toBe('20')
  })

  it('shows the stored value again if a change can’t be saved', async () => {
    const repo = new Settings()
    repo.values.set('dailyMinutes', 45)
    repo.setSetting = async () => {
      throw new Error('quota')
    }
    await mountDailyMinutesSetting(select, Promise.resolve(repo))
    select.value = '60'
    select.dispatchEvent(new Event('change'))
    for (let i = 0; i < 3; i++) await Promise.resolve()
    expect(select.value).toBe('45')
    expect(repo.values.get('dailyMinutes')).toBe(45)
  })

  it('stays disabled when storage is unavailable', async () => {
    await mountDailyMinutesSetting(select, Promise.reject(new Error('no IndexedDB')))
    expect(select.disabled).toBe(true)
  })
})
