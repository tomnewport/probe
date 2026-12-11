import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { buildIntroCards } from '../learn/flashcards'
import { normaliseAnswer } from '../learn/grading'
import { buildListeningQuestions } from '../speed/listening-drill'
import { CHOICE_DECOY_COUNT, VocabItem } from './schema'
import { loadContentFile } from './validate'

const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const phrase = bundle.vocab.find((item) => item.id === 'phrase.zwei-vor-12')!

it('draws three near misses from the same eight choices in lessons and listening', () => {
  const distractors = bundle.vocab.filter((item) => !item.decoys).slice(0, 10)
  const bank = phrase.decoys!
  expect(bank).toHaveLength(CHOICE_DECOY_COUNT)
  expect(bank).toContain('Three bars before figure 12')
  expect(bank).toContain('Two bars after figure 12')

  const seen = new Set<string>()
  for (let seed = 0; seed <= 20; seed++) {
    const config = { distractors, random: () => seed / 21 }
    const [intro] = buildIntroCards([phrase], config)
    const [listening] = buildListeningQuestions([phrase], config)
    expect(intro.options).toEqual(listening.options)
    expect(intro.options).toHaveLength(4)
    expect(new Set(intro.options.map(normaliseAnswer)).size).toBe(4)
    const wrong = intro.options.filter((answer) => answer !== phrase.en[0])
    expect(wrong).toHaveLength(3)
    for (const answer of wrong) {
      expect(bank).toContain(answer)
      seen.add(answer)
    }
  }
  expect(seen).toEqual(new Set(bank))
})

it('rejects wrong-sized banks, repeated decoys and decoys that match accepted alternatives', () => {
  const bank = phrase.decoys!
  const acceptedAlternative = phrase.alternatives!.en![0]
  const invalid = [acceptedAlternative.toUpperCase() + '.', ...bank.slice(1, -1), bank[1] + '?']
  const result = VocabItem.safeParse({ ...phrase, decoys: invalid })
  expect(result.error?.issues.map((issue) => issue.message)).toEqual([
    'choice decoy matches an accepted answer',
    'duplicate choice decoy after grading normalization',
  ])
  expect(VocabItem.safeParse({ ...phrase, decoys: bank.slice(1) }).success).toBe(false)
})
