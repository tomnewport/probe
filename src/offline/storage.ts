/** Result of asking the browser to keep offline data under storage pressure. */
export type PersistenceStatus = 'persisted' | 'denied' | 'unsupported'

type StorageLike = Partial<Pick<StorageManager, 'persist' | 'persisted'>>

/**
 * Requests persistent storage (unless already granted) so the browser doesn't evict
 * cached content and audio. Never throws.
 */
export async function requestPersistence(storage: StorageLike | undefined): Promise<PersistenceStatus> {
  if (!storage?.persist) return 'unsupported'
  try {
    if (await storage.persisted?.()) return 'persisted'
    return (await storage.persist()) ? 'persisted' : 'denied'
  } catch {
    return 'denied'
  }
}

export const persistenceLabel: Record<PersistenceStatus, string> = {
  persisted: 'Persistent: offline content and audio won’t be cleared automatically.',
  denied: 'Not persistent: the browser may clear offline content and audio if the device runs low on space.',
  unsupported: 'Not supported by this browser: offline content and audio may be cleared if the device runs low on space.',
}
