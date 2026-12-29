import { describe, expect, it } from 'vitest'
import { paragraphSentences, storySentenceAudioId, storySentences } from './scenes'

describe('paragraphSentences', () => {
  it('ends a sentence at its final punctuation and any closing quotation mark', () => {
    expect(paragraphSentences('Guten Morgen! Sie sind neu hier, oder? Gut …  Danke.')).toEqual(['Guten Morgen!', 'Sie sind neu hier, oder?', 'Gut …', 'Danke.'])
    expect(paragraphSentences('Sie ruft: „Zwei Takte vor C.“ Mira wartet.')).toEqual(['Sie ruft: „Zwei Takte vor C.“', 'Mira wartet.'])
  })

  it('splits after a number that ends a sentence, but not after an ordinal, a time or an abbreviation', () => {
    expect(paragraphSentences('Zwei Takte nach 12. Bitte nicht schleppen.')).toHaveLength(2)
    expect(paragraphSentences('Am 3. Mai um 11.20 Uhr, z. B. mit Dr. Weber.')).toHaveLength(1)
  })

  it('numbers sentences across paragraphs', () => {
    expect(storySentences({ paragraphs: ['Eins. Zwei.', 'Drei'] })).toEqual(['Eins.', 'Zwei.', 'Drei'])
    expect(storySentenceAudioId('story.a', 2)).toBe('tts.story.a.sentence.3')
  })
})
