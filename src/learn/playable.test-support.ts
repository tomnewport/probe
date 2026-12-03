import type { LessonType } from '../content/schema'

/**
 * A lesson type with no player, for tests of how lessons with no player are handled
 * ("Coming soon", skipped by the next lesson, left out of counts). Every real lesson type
 * has a player now (score since #158), so this stands in for a future type that doesn't yet.
 */
export const NO_PLAYER_TYPE = 'no-player' as unknown as LessonType
