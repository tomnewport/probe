import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  backupFileName,
  createBackup,
  parseBackup,
  restoreBackup,
  serializeBackup,
  type Backup,
} from './backup'
import { openLearnerRepository } from './idb'
import type { LearnerRepository } from './repository'

let factory: IDBFactory
let clock: number

beforeEach(() => {
  factory = new IDBFactory()
  clock = 1_000
})

let ids = 0
const open = (name: string) =>
  openLearnerRepository({ factory, name, now: () => clock, newId: () => `attempt-${++ids}` })

async function seed(repo: LearnerRepository) {
  await repo.putProgress({ id: 'lesson.ankommen-1', status: 'completed', completedAt: 900 })
  await repo.putProgress({ id: 'lesson.probe-1', status: 'started' })
  await repo.putReview({
    id: 'vocab.probe:de-en',
    due: 5_000,
    lastReviewedAt: 1_000,
    reps: 2,
    lapses: 1,
    params: { ease: 2.3, intervalDays: 6 },
  })
  await repo.addAttempt({
    itemId: 'vocab.probe',
    exerciseType: 'flashcard-de-en',
    cardId: 'vocab.probe:de-en',
    correct: true,
    answer: 'rehearsal',
    responseMs: 1_234,
    at: 1_000,
  })
  await repo.setSetting('sound', false)
  await repo.setSetting('voice', null)
}

const empty = () => ({ progress: [], reviews: [], attempts: [], settings: [] })
const backupOf = (records: Partial<Backup['records']>): Backup => ({
  format: BACKUP_FORMAT,
  version: BACKUP_VERSION,
  exportedAt: '2026-11-30T12:00:00.000Z',
  records: { ...empty(), ...records },
})

describe('progress backup', () => {
  it('round-trips every record through a file into an empty device', async () => {
    const phone = await open('old-phone')
    await seed(phone)
    const before = await phone.exportRecords()

    const text = serializeBackup(await createBackup(phone, Date.UTC(2026, 10, 30, 12)))
    const parsed = parseBackup(text)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const newPhone = await open('new-phone')
    clock = 99_000 // import must keep the original updatedAt, not stamp a new one
    await restoreBackup(newPhone, parsed.backup, 'merge')
    expect(await newPhone.exportRecords()).toEqual(before)
  })

  it('writes a versioned JSON file', async () => {
    const repo = await open('device')
    await seed(repo)
    const json = JSON.parse(serializeBackup(await createBackup(repo, Date.UTC(2026, 10, 30, 12))))
    expect(json.format).toBe('probe-progress')
    expect(json.version).toBe(1)
    expect(json.exportedAt).toBe('2026-11-30T12:00:00.000Z')
    expect(json.records.progress).toHaveLength(2)
    expect(json.records.reviews).toHaveLength(1)
    expect(json.records.attempts).toHaveLength(1)
    expect(json.records.settings).toHaveLength(2)
  })

  it('names the file after the local date', () => {
    expect(backupFileName(new Date(2026, 0, 5, 23, 59).getTime())).toBe('probe-progress-2026-01-05.json')
  })

  describe('parseBackup', () => {
    const valid = () => backupOf({ progress: [{ id: 'lesson.a', status: 'started', updatedAt: 1 }] })
    const parse = (value: unknown) => parseBackup(JSON.stringify(value))

    it('accepts a valid file', () => {
      expect(parse(valid())).toEqual({ ok: true, backup: valid() })
    })

    it('rejects files that are not JSON or not progress files', () => {
      expect(parseBackup('not json')).toEqual({ ok: false, error: expect.stringMatching(/isn’t a Probe progress file/) })
      expect(parse({ hello: 'world' })).toEqual({ ok: false, error: expect.stringMatching(/isn’t a Probe progress file/) })
      expect(parse(null)).toMatchObject({ ok: false })
    })

    it('rejects files from a newer version', () => {
      expect(parse({ ...valid(), version: BACKUP_VERSION + 1 })).toEqual({
        ok: false,
        error: expect.stringMatching(/newer version/),
      })
    })

    it('rejects damaged files', () => {
      const damaged: unknown[] = [
        { ...valid(), records: { ...valid().records, reviews: undefined } },
        { ...valid(), exportedAt: 'yesterday' },
        backupOf({ progress: [{ id: 'lesson.a', status: 'done', updatedAt: 1 }] as never }),
        backupOf({ progress: [{ id: 'lesson.a', status: 'started' }] as never }),
        backupOf({ settings: [{ id: 'sound', value: { nested: true }, updatedAt: 1 }] as never }),
        backupOf({
          progress: [
            { id: 'lesson.a', status: 'started', updatedAt: 1 },
            { id: 'lesson.a', status: 'completed', updatedAt: 2 },
          ],
        }),
        { ...valid(), records: { ...valid().records, extra: [] } },
      ]
      for (const file of damaged) {
        expect(parse(file)).toEqual({ ok: false, error: expect.stringMatching(/damaged/) })
      }
    })
  })

  describe('import modes', () => {
    let repo: LearnerRepository
    beforeEach(async () => {
      repo = await open('device')
      clock = 2_000
      await repo.putProgress({ id: 'lesson.both-newer-here', status: 'completed', completedAt: 1_500 })
      await repo.putProgress({ id: 'lesson.both-newer-there', status: 'started' })
      await repo.putProgress({ id: 'lesson.only-here', status: 'started' })
      await repo.setSetting('sound', true)
    })

    const incoming = backupOf({
      progress: [
        { id: 'lesson.both-newer-here', status: 'started', updatedAt: 1_000 },
        { id: 'lesson.both-newer-there', status: 'completed', completedAt: 2_500, updatedAt: 3_000 },
        { id: 'lesson.only-there', status: 'started', updatedAt: 500 },
      ],
      attempts: [
        { id: 'a-1', itemId: 'vocab.probe', exerciseType: 'flashcard-de-en', correct: false, responseMs: 900, at: 800, updatedAt: 800 },
      ],
    })

    it('merge keeps the more recent copy of each record and everything on either side', async () => {
      await restoreBackup(repo, incoming, 'merge')
      const progress = Object.fromEntries((await repo.listProgress()).map((p) => [p.id, p]))
      expect(progress).toEqual({
        'lesson.both-newer-here': { id: 'lesson.both-newer-here', status: 'completed', completedAt: 1_500, updatedAt: 2_000 },
        'lesson.both-newer-there': { id: 'lesson.both-newer-there', status: 'completed', completedAt: 2_500, updatedAt: 3_000 },
        'lesson.only-here': { id: 'lesson.only-here', status: 'started', updatedAt: 2_000 },
        'lesson.only-there': { id: 'lesson.only-there', status: 'started', updatedAt: 500 },
      })
      expect((await repo.listAttempts()).map((a) => a.id)).toEqual(['a-1'])
      expect(await repo.getSetting('sound')).toBe(true)
    })

    it('merge keeps the stored copy on a tie', async () => {
      await restoreBackup(repo, backupOf({ settings: [{ id: 'sound', value: false, updatedAt: 2_000 }] }), 'merge')
      expect(await repo.getSetting('sound')).toBe(true)
    })

    it('merge uses the latest copy when an id repeats within the import', async () => {
      const records = backupOf({
        progress: [
          { id: 'lesson.dup', status: 'completed', completedAt: 4_000, updatedAt: 5_000 },
          { id: 'lesson.dup', status: 'started', updatedAt: 1_000 },
          { id: 'lesson.both-newer-there', status: 'started', updatedAt: 2_500 },
          { id: 'lesson.both-newer-there', status: 'completed', completedAt: 2_900, updatedAt: 3_000 },
        ],
      }).records
      await repo.importRecords(records, 'merge')
      expect(await repo.getProgress('lesson.dup')).toEqual(records.progress[0])
      expect(await repo.getProgress('lesson.both-newer-there')).toEqual(records.progress[3])
    })

    it('replace uses the latest copy when an id repeats within the import', async () => {
      const records = backupOf({
        progress: [
          { id: 'lesson.dup', status: 'completed', completedAt: 4_000, updatedAt: 5_000 },
          { id: 'lesson.dup', status: 'started', updatedAt: 1_000 },
        ],
      }).records
      await repo.importRecords(records, 'replace')
      expect(await repo.listProgress()).toEqual([records.progress[0]])
    })

    it('replace deletes this device’s records first', async () => {
      await restoreBackup(repo, incoming, 'replace')
      expect(await repo.exportRecords()).toEqual(incoming.records)
    })

    // A record IndexedDB cannot store: it has no key, so the put throws.
    const keyless = { status: 'started', updatedAt: 1 } as never
    // A record with a key that IndexedDB cannot clone, so the put inside the merge's get handler throws.
    const uncloneable = { id: 'lesson.uncloneable', status: 'started', updatedAt: 1, bad: () => {} } as never

    it('a failed replace changes nothing', async () => {
      const before = await repo.exportRecords()
      const failing = backupOf({ ...incoming.records, progress: [...incoming.records.progress, keyless] })
      await expect(repo.importRecords(failing.records, 'replace')).rejects.toThrow()
      expect(await repo.exportRecords()).toEqual(before)
    })

    it('a failed merge changes nothing', async () => {
      const before = await repo.exportRecords()
      for (const bad of [keyless, uncloneable]) {
        const failing = backupOf({ ...incoming.records, progress: [...incoming.records.progress, bad] })
        await expect(repo.importRecords(failing.records, 'merge')).rejects.toThrow()
        expect(await repo.exportRecords()).toEqual(before)
      }
    })
  })
})
