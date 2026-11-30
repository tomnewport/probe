import type {
  Attempt,
  ImportMode,
  LearnerRecords,
  LearnerRepository,
  NewAttempt,
  Progress,
  ReviewSchedule,
  Setting,
  SettingValue,
  StoredRecord,
  Writable,
} from './repository'

export const DB_NAME = 'probe-learner'

export const STORES = {
  progress: 'progress',
  reviews: 'reviews',
  attempts: 'attempts',
  settings: 'settings',
} as const

type StoreName = (typeof STORES)[keyof typeof STORES]

/**
 * Schema migrations. `MIGRATIONS[n]` upgrades the database from version `n` to
 * `n + 1`, so the database version is `MIGRATIONS.length`. Append new
 * migrations; never edit or reorder published ones. A migration may rewrite
 * existing records through `tx`.
 */
export type Migration = (db: IDBDatabase, tx: IDBTransaction) => void

export const MIGRATIONS: readonly Migration[] = [
  // v1: initial stores. Every store is keyed by `id`.
  (db) => {
    db.createObjectStore(STORES.progress, { keyPath: 'id' })
    const reviews = db.createObjectStore(STORES.reviews, { keyPath: 'id' })
    reviews.createIndex('due', 'due')
    const attempts = db.createObjectStore(STORES.attempts, { keyPath: 'id' })
    attempts.createIndex('at', 'at')
    attempts.createIndex('itemId', 'itemId')
    db.createObjectStore(STORES.settings, { keyPath: 'id' })
  },
]

export interface OpenOptions {
  name?: string
  /** Defaults to the global `indexedDB`. */
  factory?: IDBFactory
  /** Defaults to `MIGRATIONS`; tests pass extra migrations to exercise upgrades. */
  migrations?: readonly Migration[]
  /** Clock for `updatedAt`; defaults to `Date.now`. */
  now?: () => number
  /** Id generator for new attempts; defaults to `crypto.randomUUID`. */
  newId?: () => string
}

/** Open (creating or upgrading as needed) the learner database. */
export function openLearnerDb(options: OpenOptions = {}): Promise<IDBDatabase> {
  const { name = DB_NAME, factory = indexedDB, migrations = MIGRATIONS } = options
  return new Promise((resolve, reject) => {
    const request = factory.open(name, migrations.length)
    request.onupgradeneeded = (event) => {
      const db = request.result
      const tx = request.transaction!
      for (let v = event.oldVersion; v < migrations.length; v++) migrations[v](db, tx)
    }
    request.onsuccess = () => {
      const db = request.result
      // Let a newer version of the app (e.g. in another tab) upgrade the schema.
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onerror = () => reject(request.error)
  })
}

/** Open the learner database and return a repository backed by it. */
export async function openLearnerRepository(options: OpenOptions = {}): Promise<LearnerRepository> {
  return new IdbLearnerRepository(await openLearnerDb(options), options)
}

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const committed = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'))
  })

export class IdbLearnerRepository implements LearnerRepository {
  private readonly now: () => number
  private readonly newId: () => string

  constructor(
    private readonly db: IDBDatabase,
    options: Pick<OpenOptions, 'now' | 'newId'> = {},
  ) {
    this.now = options.now ?? Date.now
    this.newId = options.newId ?? (() => crypto.randomUUID())
  }

  getProgress(id: string) {
    return this.get<Progress>(STORES.progress, id)
  }
  listProgress() {
    return this.getAll<Progress>(STORES.progress)
  }
  putProgress(progress: Writable<Progress>) {
    return this.put<Progress>(STORES.progress, progress)
  }

  getReview(id: string) {
    return this.get<ReviewSchedule>(STORES.reviews, id)
  }
  listReviews() {
    return this.getAll<ReviewSchedule>(STORES.reviews)
  }
  listDueReviews(now: number) {
    return this.getAll<ReviewSchedule>(STORES.reviews, 'due', IDBKeyRange.upperBound(now))
  }
  putReview(review: Writable<ReviewSchedule>) {
    return this.put<ReviewSchedule>(STORES.reviews, review)
  }

  addAttempt(attempt: NewAttempt) {
    return this.put<Attempt>(STORES.attempts, { ...attempt, id: this.newId() })
  }
  listAttempts({ from, to }: { from?: number; to?: number } = {}) {
    let range: IDBKeyRange | undefined
    if (from !== undefined && to !== undefined) range = IDBKeyRange.bound(from, to, false, true)
    else if (from !== undefined) range = IDBKeyRange.lowerBound(from)
    else if (to !== undefined) range = IDBKeyRange.upperBound(to, true)
    return this.getAll<Attempt>(STORES.attempts, 'at', range)
  }

  async getSetting(key: string): Promise<SettingValue | undefined> {
    return (await this.get<Setting>(STORES.settings, key))?.value
  }
  listSettings() {
    return this.getAll<Setting>(STORES.settings)
  }
  setSetting(key: string, value: SettingValue) {
    return this.put<Setting>(STORES.settings, { id: key, value })
  }

  async exportRecords(): Promise<LearnerRecords> {
    const [progress, reviews, attempts, settings] = await Promise.all([
      this.listProgress(),
      this.listReviews(),
      this.listAttempts(),
      this.listSettings(),
    ])
    return { progress, reviews, attempts, settings }
  }

  async importRecords(records: LearnerRecords, mode: ImportMode): Promise<void> {
    const names = Object.values(STORES)
    const tx = this.db.transaction(names, 'readwrite')
    const result = committed(tx)
    try {
      for (const name of names) {
        const store = tx.objectStore(name)
        if (mode === 'replace') store.clear()
        for (const record of latestById(records[name] as StoredRecord[])) {
          if (mode === 'replace') {
            store.put(record)
            continue
          }
          // Every get is queued before any put (puts only start in onsuccess), so
          // a get never sees this import's own writes; latestById makes ids unique.
          const existing = store.get(record.id)
          existing.onsuccess = () => {
            const current = existing.result as StoredRecord | undefined
            if (!current || current.updatedAt < record.updatedAt) store.put(record)
          }
        }
      }
    } catch (error) {
      tx.abort()
      await result.catch(() => {})
      throw error
    }
    await result
  }

  close() {
    this.db.close()
  }

  private async get<T>(store: StoreName, id: string): Promise<T | undefined> {
    return done<T | undefined>(this.db.transaction(store).objectStore(store).get(id))
  }

  private async getAll<T>(store: StoreName, index?: string, range?: IDBKeyRange): Promise<T[]> {
    const os = this.db.transaction(store).objectStore(store)
    return done<T[]>((index ? os.index(index) : os).getAll(range))
  }

  private async put<T extends StoredRecord>(store: StoreName, record: Writable<T>): Promise<T> {
    const stored = { ...record, updatedAt: this.now() } as T
    const tx = this.db.transaction(store, 'readwrite')
    tx.objectStore(store).put(stored)
    await committed(tx)
    return stored
  }
}

/** One record per id: the one with the later `updatedAt` (the first on a tie), in first-seen order. */
function latestById(records: StoredRecord[]): StoredRecord[] {
  const byId = new Map<unknown, StoredRecord>()
  for (const record of records) {
    const kept = byId.get(record.id)
    if (!kept || kept.updatedAt < record.updatedAt) byId.set(record.id, record)
  }
  return [...byId.values()]
}
