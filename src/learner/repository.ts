/**
 * Learner state: everything the app learns about the learner, as opposed to
 * course content (which is static and versioned separately).
 *
 * UI code talks only to `LearnerRepository`. The IndexedDB implementation lives
 * in `./idb.ts`; a later sync layer can wrap or replace it without UI changes.
 *
 * Every record has a stable `id` and an `updatedAt` timestamp (epoch ms) so
 * records can be compared and merged one at a time when syncing or importing.
 * The repository sets `updatedAt` on every write.
 */

/** Fields the repository stamps on every write. */
export interface StoredRecord {
  id: string
  /** Epoch milliseconds of the last write. */
  updatedAt: number
}

/** A record as passed to a write: the repository fills in `updatedAt`. */
export type Writable<T extends StoredRecord> = Omit<T, 'updatedAt'>

/** Progress through one piece of content, keyed by its content id (e.g. a lesson id). */
export interface Progress extends StoredRecord {
  status: 'started' | 'completed'
  /** Epoch ms when the content was first completed. */
  completedAt?: number
}

/**
 * Spaced-repetition state for one card, keyed by card id (e.g. `<item id>:de-en`).
 * `due` is shared by every scheduler; algorithm-specific numbers (ease and
 * interval for SM-2, stability and difficulty for FSRS, ...) go in `params`.
 */
export interface ReviewSchedule extends StoredRecord {
  /** Epoch ms when the card is next due. */
  due: number
  /** Epoch ms of the last review, if any. */
  lastReviewedAt?: number
  /** Successful reviews in a row. */
  reps: number
  /** Times the card was forgotten after being learned. */
  lapses: number
  params: Record<string, number>
}

/** One answer to one exercise. Attempts are append-only. */
export interface Attempt extends StoredRecord {
  /** Content id of the item or exercise answered. */
  itemId: string
  /** Kind of exercise, e.g. `flashcard-de-en`, `listening`. */
  exerciseType: string
  /**
   * Review card this attempt was for (e.g. `<item id>:de-en`), set by
   * `recordReview` whether or not the attempt affects scheduling.
   */
  cardId?: string
  correct: boolean
  /** What the learner typed or chose, if relevant. */
  answer?: string
  /** Time from prompt shown to answer submitted, in milliseconds. */
  responseMs: number
  /** Epoch ms when the answer was submitted. */
  at: number
}

/** New attempt: the repository assigns `id` and `updatedAt`. */
export type NewAttempt = Omit<Attempt, 'id' | 'updatedAt'>

export type SettingValue = string | number | boolean | null

/** One setting, keyed by name (e.g. `sound`, `haptics`). */
export interface Setting extends StoredRecord {
  value: SettingValue
}

/** Every learner record, one array per store, as stored (with `updatedAt`). */
export interface LearnerRecords {
  progress: Progress[]
  reviews: ReviewSchedule[]
  attempts: Attempt[]
  settings: Setting[]
}

/**
 * How `importRecords` combines incoming records with the ones already stored:
 * - `merge`: record by record, the one with the later `updatedAt` wins (the
 *   stored one on a tie); records only on one side are kept.
 * - `replace`: everything stored is deleted first.
 * In both modes, if one store's incoming records repeat an id, only the one
 * with the later `updatedAt` (the first on a tie) is used.
 */
export type ImportMode = 'merge' | 'replace'

export interface LearnerRepository {
  getProgress(id: string): Promise<Progress | undefined>
  listProgress(): Promise<Progress[]>
  putProgress(progress: Writable<Progress>): Promise<Progress>

  getReview(id: string): Promise<ReviewSchedule | undefined>
  listReviews(): Promise<ReviewSchedule[]>
  /** Cards with `due <= now`, soonest first. */
  listDueReviews(now: number): Promise<ReviewSchedule[]>
  putReview(review: Writable<ReviewSchedule>): Promise<ReviewSchedule>

  addAttempt(attempt: NewAttempt): Promise<Attempt>
  /** Attempts with `from <= at < to` (both optional), oldest first. */
  listAttempts(range?: { from?: number; to?: number }): Promise<Attempt[]>

  getSetting(key: string): Promise<SettingValue | undefined>
  listSettings(): Promise<Setting[]>
  setSetting(key: string, value: SettingValue): Promise<Setting>

  /** Every stored record, for export. */
  exportRecords(): Promise<LearnerRecords>
  /**
   * Write records as given, keeping their `updatedAt`, in one transaction (all
   * or nothing). See `ImportMode`.
   */
  importRecords(records: LearnerRecords, mode: ImportMode): Promise<void>

  close(): void
}
