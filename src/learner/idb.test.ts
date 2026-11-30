import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { MIGRATIONS, STORES, openLearnerDb, openLearnerRepository, type Migration } from './idb'
import type { LearnerRepository } from './repository'

let factory: IDBFactory
let clock: number
const now = () => clock

beforeEach(() => {
  factory = new IDBFactory() // fresh, empty databases for every test
  clock = 1_000
})

const open = (migrations?: readonly Migration[]) =>
  openLearnerRepository({ factory, now, migrations, newId: idSequence() })

function idSequence() {
  let n = 0
  return () => `attempt-${++n}`
}

describe('IdbLearnerRepository', () => {
  let repo: LearnerRepository
  beforeEach(async () => {
    repo = await open()
  })

  it('writes and reads progress, stamping updatedAt', async () => {
    expect(await repo.getProgress('lesson.ankommen-1')).toBeUndefined()

    const saved = await repo.putProgress({ id: 'lesson.ankommen-1', status: 'started' })
    expect(saved).toEqual({ id: 'lesson.ankommen-1', status: 'started', updatedAt: 1_000 })

    clock = 2_000
    await repo.putProgress({ id: 'lesson.ankommen-1', status: 'completed', completedAt: 1_900 })
    await repo.putProgress({ id: 'lesson.probe-1', status: 'started' })

    expect(await repo.getProgress('lesson.ankommen-1')).toEqual({
      id: 'lesson.ankommen-1',
      status: 'completed',
      completedAt: 1_900,
      updatedAt: 2_000,
    })
    expect((await repo.listProgress()).map((p) => p.id)).toEqual(['lesson.ankommen-1', 'lesson.probe-1'])
  })

  it('writes and reads review schedules and lists due cards soonest first', async () => {
    const card = { reps: 0, lapses: 0, params: { ease: 2.5, intervalDays: 1 } }
    await repo.putReview({ id: 'vocab.probe:de-en', due: 5_000, ...card })
    await repo.putReview({ id: 'vocab.buehne:de-en', due: 3_000, ...card })
    await repo.putReview({ id: 'vocab.kantine:de-en', due: 9_000, ...card })

    expect(await repo.getReview('vocab.probe:de-en')).toEqual({
      id: 'vocab.probe:de-en',
      due: 5_000,
      ...card,
      updatedAt: 1_000,
    })
    expect(await repo.listReviews()).toHaveLength(3)
    expect((await repo.listDueReviews(5_000)).map((r) => r.id)).toEqual(['vocab.buehne:de-en', 'vocab.probe:de-en'])
    expect(await repo.listDueReviews(2_999)).toEqual([])
  })

  it('appends attempts with response times and lists them by time range', async () => {
    const base = { itemId: 'vocab.probe', exerciseType: 'flashcard-de-en', correct: true }
    const first = await repo.addAttempt({ ...base, answer: 'rehearsal', responseMs: 2_400, at: 100 })
    await repo.addAttempt({ ...base, correct: false, responseMs: 5_100, at: 300 })
    await repo.addAttempt({ ...base, responseMs: 1_800, at: 200 })

    expect(first).toEqual({ ...base, id: 'attempt-1', answer: 'rehearsal', responseMs: 2_400, at: 100, updatedAt: 1_000 })

    const all = await repo.listAttempts()
    expect(all.map((a) => a.at)).toEqual([100, 200, 300])
    expect(all.map((a) => a.responseMs)).toEqual([2_400, 1_800, 5_100])
    expect(new Set(all.map((a) => a.id)).size).toBe(3)

    expect((await repo.listAttempts({ from: 200 })).map((a) => a.at)).toEqual([200, 300])
    expect((await repo.listAttempts({ to: 300 })).map((a) => a.at)).toEqual([100, 200])
    expect((await repo.listAttempts({ from: 100, to: 200 })).map((a) => a.at)).toEqual([100])
  })

  it('writes and reads settings', async () => {
    expect(await repo.getSetting('sound')).toBeUndefined()

    await repo.setSetting('sound', true)
    clock = 2_000
    await repo.setSetting('sound', false)
    await repo.setSetting('haptics', true)

    expect(await repo.getSetting('sound')).toBe(false)
    expect(await repo.listSettings()).toEqual([
      { id: 'haptics', value: true, updatedAt: 2_000 },
      { id: 'sound', value: false, updatedAt: 2_000 },
    ])
  })

  it('keeps data across close and reopen', async () => {
    await repo.putProgress({ id: 'lesson.ankommen-1', status: 'started' })
    await repo.setSetting('haptics', false)
    repo.close()

    const reopened = await open()
    expect(await reopened.getProgress('lesson.ankommen-1')).toMatchObject({ status: 'started' })
    expect(await reopened.getSetting('haptics')).toBe(false)
  })
})

describe('migrations', () => {
  it('creates every store and index on a fresh database', async () => {
    const db = await openLearnerDb({ factory })
    expect(db.version).toBe(MIGRATIONS.length)
    expect([...db.objectStoreNames].sort()).toEqual(Object.values(STORES).sort())

    const tx = db.transaction([STORES.reviews, STORES.attempts])
    expect([...tx.objectStore(STORES.reviews).indexNames]).toEqual(['due'])
    expect([...tx.objectStore(STORES.attempts).indexNames].sort()).toEqual(['at', 'itemId'])
    for (const store of Object.values(STORES)) {
      expect(db.transaction(store).objectStore(store).keyPath).toBe('id')
    }
    db.close()
  })

  it('upgrades an existing database in place, running only the new migrations', async () => {
    const v1 = await open()
    await v1.putReview({ id: 'vocab.probe:de-en', due: 5_000, reps: 2, lapses: 0, params: { ease: 2.5 } })
    await v1.putProgress({ id: 'lesson.ankommen-1', status: 'completed', completedAt: 900 })
    v1.close()

    const ran: number[] = []
    const counted = MIGRATIONS.map<Migration>((m, i) => (db, tx) => {
      ran.push(i + 1)
      m(db, tx)
    })
    // A hypothetical v2: add an index and rewrite existing records.
    const v2: Migration = (_db, tx) => {
      ran.push(2)
      const reviews = tx.objectStore(STORES.reviews)
      reviews.createIndex('lapses', 'lapses')
      reviews.openCursor().onsuccess = (event) => {
        const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result
        if (!cursor) return
        cursor.update({ ...cursor.value, params: { ...cursor.value.params, stability: 1 } })
        cursor.continue()
      }
    }

    const upgraded = await open([...counted, v2])
    expect(ran).toEqual([2])
    expect(await upgraded.getReview('vocab.probe:de-en')).toEqual({
      id: 'vocab.probe:de-en',
      due: 5_000,
      reps: 2,
      lapses: 0,
      params: { ease: 2.5, stability: 1 },
      updatedAt: 1_000,
    })
    expect(await upgraded.getProgress('lesson.ankommen-1')).toMatchObject({ status: 'completed' })
    upgraded.close()

    const db = await openLearnerDb({ factory, migrations: [...MIGRATIONS, v2] })
    expect(db.version).toBe(MIGRATIONS.length + 1)
    expect([...db.transaction(STORES.reviews).objectStore(STORES.reviews).indexNames]).toContain('lapses')
    db.close()
  })
})
