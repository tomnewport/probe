// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupRepository } from '../learner/backup'
import type { ImportMode, LearnerRecords } from '../learner/repository'
import { mountBackup, type BackupUi } from './backup'

const records: LearnerRecords = {
  progress: [{ id: 'lesson.a', status: 'completed', completedAt: 1, updatedAt: 1 }],
  reviews: [],
  attempts: [],
  settings: [{ id: 'sound', value: true, updatedAt: 1 }],
}

function fakeRepo() {
  const imports: { records: LearnerRecords; mode: ImportMode }[] = []
  const repo: BackupRepository = {
    exportRecords: async () => records,
    importRecords: async (r, mode) => void imports.push({ records: r, mode }),
  }
  return { repo, imports }
}

const fileText = JSON.stringify({
  format: BACKUP_FORMAT,
  version: BACKUP_VERSION,
  exportedAt: '2026-11-30T12:00:00.000Z',
  records,
})

let root: HTMLElement
let ui: BackupUi
let fake: ReturnType<typeof fakeRepo>
let downloads: { blob: Blob; name: string }[]

beforeEach(() => {
  document.body.innerHTML = '<div id="backup"></div>'
  root = document.getElementById('backup')!
  fake = fakeRepo()
  downloads = []
  ui = mountBackup({
    root,
    repo: Promise.resolve(fake.repo),
    now: () => new Date(2026, 10, 30, 12).getTime(),
    download: (blob, name) => downloads.push({ blob, name }),
  })
})

const buttonNamed = (name: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLButtonElement
const status = () => root.querySelector('[role="status"]')!.textContent
const confirmBox = () => root.querySelector<HTMLElement>('.backup-confirm')!

async function choose(text: string | File) {
  const input = root.querySelector<HTMLInputElement>('input[type="file"]')!
  const file = typeof text === 'string' ? new File([text], 'progress.json', { type: 'application/json' }) : text
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change'))
  await ui.settled()
}

describe('backup settings', () => {
  it('exports a versioned JSON file', async () => {
    buttonNamed('Export progress').click()
    await ui.settled()
    expect(downloads).toHaveLength(1)
    expect(downloads[0].name).toBe('probe-progress-2026-11-30.json')
    expect(downloads[0].blob.type).toBe('application/json')
    const json = JSON.parse(await downloads[0].blob.text())
    expect(json).toMatchObject({ format: 'probe-progress', version: 1, records })
    expect(status()).toBe('Progress exported.')
  })

  it('asks for confirmation before importing, then merges', async () => {
    await choose(fileText)
    expect(fake.imports).toEqual([])
    expect(confirmBox().hidden).toBe(false)
    expect(confirmBox().textContent).toContain('1 lesson, 0 review cards and 0 answers')

    buttonNamed('Merge').click()
    await ui.settled()
    expect(fake.imports).toEqual([{ records, mode: 'merge' }])
    expect(confirmBox().hidden).toBe(true)
    expect(status()).toBe('Progress merged.')
  })

  it('replaces when the learner chooses Replace', async () => {
    await choose(fileText)
    buttonNamed('Replace').click()
    await ui.settled()
    expect(fake.imports).toEqual([{ records, mode: 'replace' }])
    expect(status()).toBe('Progress replaced.')
  })

  it('imports nothing when cancelled', async () => {
    await choose(fileText)
    buttonNamed('Cancel').click()
    await ui.settled()
    expect(fake.imports).toEqual([])
    expect(confirmBox().hidden).toBe(true)
    expect(status()).toBe('Import cancelled.')
  })

  it('rejects an invalid file without asking', async () => {
    await choose('{"format":"something-else"}')
    expect(confirmBox().hidden).toBe(true)
    expect(status()).toMatch(/isn’t a Probe progress file/)
    expect(fake.imports).toEqual([])
  })

  it('reports a failed import', async () => {
    fake.repo.importRecords = async () => {
      throw new Error('quota')
    }
    await choose(fileText)
    buttonNamed('Merge').click()
    await ui.settled()
    expect(status()).toMatch(/Nothing was changed/)
  })

  it('labels the confirmation with the file summary and the question', async () => {
    await choose(fileText)
    const group = confirmBox()
    expect(group.getAttribute('role')).toBe('group')
    const label = group
      .getAttribute('aria-labelledby')!
      .split(' ')
      .map((id) => document.getElementById(id)!.textContent)
      .join(' ')
    expect(label).toContain('1 lesson, 0 review cards and 0 answers')
    expect(label).toContain('Merge it with the progress on this device')
    expect(group.contains(document.activeElement)).toBe(true)
  })

  it('reports a file that can’t be read and keeps working', async () => {
    const unreadable = new File([''], 'progress.json')
    unreadable.text = () => Promise.reject(new Error('NotReadableError'))
    await choose(unreadable)
    expect(confirmBox().hidden).toBe(true)
    expect(status()).toMatch(/Couldn’t read that file/)

    buttonNamed('Export progress').click()
    await ui.settled()
    expect(downloads).toHaveLength(1)
    expect(status()).toBe('Progress exported.')
  })
})
