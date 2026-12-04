import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { loadCast } from '../tts/cast'
import { CARD_FRONTS, cardFront, handle } from './fronts'

const cast = loadCast(resolve(__dirname, '../../docs/characters'))
const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle

describe('who fronts each Today card', () => {
  it('maps each card kind to a cast character, in a pose their sheet has', () => {
    expect(CARD_FRONTS).toEqual({
      learn: { characterId: 'mira', pose: 'neutral' },
      video: { characterId: 'nico', pose: 'neutral' },
      reviews: { characterId: 'toni', pose: 'neutral' },
      speed: { characterId: 'maestra-vera', pose: 'action' },
      bonus: { characterId: 'alex', pose: 'reward' },
      days: { characterId: 'ines', pose: 'neutral' },
    })
    for (const front of Object.values(CARD_FRONTS)) {
      expect(cast.find((c) => c.characterId === front.characterId)?.poses).toContain(front.pose)
    }
  })

  it('fronts a lesson with its track’s cast, first in the list, and Mira for a track with no cast', () => {
    expect(cardFront('learn', { cast: ['karl', 'mira'] })).toEqual({ characterId: 'karl', pose: 'neutral' })
    expect(cardFront('learn', { cast: [] })).toEqual(CARD_FRONTS.learn)
    expect(cardFront('learn', {})).toEqual(CARD_FRONTS.learn)
    expect(cardFront('learn')).toEqual(CARD_FRONTS.learn)
    // Only Learn follows the track.
    expect(cardFront('speed', { cast: ['karl'] })).toEqual(CARD_FRONTS.speed)
    // Every track's lead is in the cast.
    for (const track of bundle.tracks) {
      const { characterId, pose } = cardFront('learn', track)
      expect(cast.find((c) => c.characterId === characterId)?.poses).toContain(pose)
    }
  })

  it('makes a handle from the character id', () => {
    expect(handle('maestra-vera')).toBe('@maestra_vera')
    expect(handle('karl')).toBe('@karl')
  })
})
