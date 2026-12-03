import type { Lesson, LessonType } from '../content/schema'

/**
 * Lesson types that have a player: every type so far (score since #158). A type left out
 * would be listed in the Syllabus as "Coming soon" but skipped by the next lesson, left out
 * of track and course percentages, and never counted by a lesson goal.
 */
export const PLAYABLE_LESSON_TYPES: ReadonlySet<LessonType> = new Set<LessonType>(['vocab', 'grammar', 'conversation', 'story', 'score'])

/** Whether the learner can play this lesson type yet. */
export const isPlayable = (lesson: Pick<Lesson, 'type'>): boolean => PLAYABLE_LESSON_TYPES.has(lesson.type)
