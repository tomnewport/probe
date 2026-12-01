import { z } from 'zod/mini'
import type { ImportMode, LearnerRecords, LearnerRepository } from './repository'

/**
 * Progress backup files: every learner record in one versioned JSON document,
 * so a learner can move their progress to another device before sync exists.
 *
 * `version` is the file format version. Increase it (and teach `parseBackup` to
 * read the older versions) whenever the shape of the file changes.
 */
export const BACKUP_FORMAT = 'probe-progress'
export const BACKUP_VERSION = 1

export interface Backup {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  /** When the file was made, as an ISO 8601 string. */
  exportedAt: string
  records: LearnerRecords
}

export type BackupRepository = Pick<LearnerRepository, 'exportRecords' | 'importRecords'>

// zod/mini keeps the validator small in the app bundle. `z.number()` rejects NaN and Infinity.
const Id = z.string().check(z.minLength(1))
const Time = z.number()
const Count = z.int().check(z.gte(0))
const base = { id: Id, updatedAt: Time }

const Progress = z.strictObject({
  ...base,
  status: z.enum(['started', 'completed']),
  completedAt: z.optional(Time),
})

const ReviewSchedule = z.strictObject({
  ...base,
  due: Time,
  lastReviewedAt: z.optional(Time),
  reps: Count,
  lapses: Count,
  params: z.record(z.string(), z.number()),
})

const Attempt = z.strictObject({
  ...base,
  itemId: Id,
  exerciseType: Id,
  cardId: z.optional(Id),
  correct: z.boolean(),
  answer: z.optional(z.string()),
  responseMs: z.number().check(z.gte(0)),
  at: Time,
})

const Setting = z.strictObject({
  ...base,
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
})

/** Each store's records must have distinct ids. */
const unique = <T extends z.ZodMiniType<{ id: string }>>(record: T) =>
  z.array(record).check(z.refine((records) => new Set(records.map((r) => r.id)).size === records.length))

const BackupSchema = z.strictObject({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  exportedAt: z.iso.datetime(),
  records: z.strictObject({
    progress: unique(Progress),
    reviews: unique(ReviewSchedule),
    attempts: unique(Attempt),
    settings: unique(Setting),
  }),
})

/** Collect every learner record into a backup. */
export async function createBackup(repo: BackupRepository, now: number): Promise<Backup> {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    records: await repo.exportRecords(),
  }
}

export const serializeBackup = (backup: Backup): string => JSON.stringify(backup, null, 2) + '\n'

/** File name for a backup made at `now`, e.g. `probe-progress-2026-11-30.json` (local date). */
export function backupFileName(now: number): string {
  const d = new Date(now)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${BACKUP_FORMAT}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`
}

export type ParseResult = { ok: true; backup: Backup } | { ok: false; error: string }

/**
 * Read and validate a backup file's text. Errors are written for the learner:
 * nothing is imported unless the whole file is valid.
 */
export function parseBackup(text: string): ParseResult {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, error: 'This file isn’t a Probe progress file.' }
  }
  if (typeof json !== 'object' || json === null || (json as { format?: unknown }).format !== BACKUP_FORMAT) {
    return { ok: false, error: 'This file isn’t a Probe progress file.' }
  }
  const version = (json as { version?: unknown }).version
  if (typeof version === 'number' && version > BACKUP_VERSION) {
    return { ok: false, error: 'This file was made by a newer version of Probe. Update the app and try again.' }
  }
  const result = BackupSchema.safeParse(json)
  if (!result.success) return { ok: false, error: 'This progress file is damaged and can’t be imported.' }
  return { ok: true, backup: result.data as Backup }
}

/** Write a backup's records to the repository (see `ImportMode`). */
export function restoreBackup(repo: BackupRepository, backup: Backup, mode: ImportMode): Promise<void> {
  return repo.importRecords(backup.records, mode)
}
