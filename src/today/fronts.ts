import type { Track } from '../content/schema'

/** The kinds of post card in Today's feed. */
export type CardKind = 'learn' | 'video' | 'reviews' | 'speed' | 'bonus' | 'days'

/** The cast character who fronts a card, and the pose shown in its media square. */
export interface CardFront {
  characterId: string
  pose: string
}

/**
 * Who fronts each card kind on Today (#160), from the cast in `docs/characters`:
 *
 * - Learn: the lesson's track's cast, first in the list (e.g. Karl for Ankommen); `learn` here is
 *   the fallback for a track with no cast (Mira, a fellow singer);
 * - Video: the post's own character; `video` here fronts the card when there is no post to show
 *   (all caught up): Nico, the stage director;
 * - Reviews: Toni, the prompter, who feeds you the lines you've half forgotten;
 * - Speed drill: Maestra Vera, the conductor;
 * - Bonus game: Alex, the stage technician;
 * - 5-day plan: Ines, the stage manager, who runs the schedule (no media, header only).
 */
export const CARD_FRONTS: Readonly<Record<CardKind, CardFront>> = {
  learn: { characterId: 'mira', pose: 'neutral' },
  video: { characterId: 'nico', pose: 'neutral' },
  reviews: { characterId: 'toni', pose: 'neutral' },
  speed: { characterId: 'maestra-vera', pose: 'action' },
  bonus: { characterId: 'alex', pose: 'reward' },
  days: { characterId: 'ines', pose: 'neutral' },
}

/** The character fronting a card of `kind`; for Learn, the first of `track`'s cast if it has one. */
export function cardFront(kind: CardKind, track?: Pick<Track, 'cast'>): CardFront {
  const lead = kind === 'learn' ? track?.cast?.[0] : undefined
  return lead ? { characterId: lead, pose: CARD_FRONTS.learn.pose } : CARD_FRONTS[kind]
}

/** A character's handle on the feed, e.g. `@maestra_vera`. */
export const handle = (characterId: string) => `@${characterId.replace(/-/g, '_')}`
