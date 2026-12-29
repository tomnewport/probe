import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../../content/schema'
import { germanForm } from '../../learn/german-form'
import { listeningPool } from '../../speed/drills'
import { seededRandom } from '../random'
import { BUBBLES, CALL_PREFIX, CALLS_PER_ROUND, MIN_MS, PACKS, packProps, planRound, START_MS, timeLimit } from './props'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../../content/bundle.json'), 'utf8')) as ContentBundle

describe('the prop packs', () => {
  it('are Requisite, Kostüm, Maske and Ring', () => {
    expect(PACKS.map((p) => p.de)).toEqual(['Requisite', 'Kostüm', 'Maske', 'Ring'])
  })

  it.each(PACKS.map((p) => [p.de, p] as const))('%s: every prop is a noun in the bundle, called by the Inspizient with its article', (_, pack) => {
    const props = packProps(bundle, pack)
    expect(props).toHaveLength(pack.props.length)
    expect(props.length).toBeGreaterThanOrEqual(BUBBLES)
    for (const { item, call, icon } of props) {
      expect(item.partOfSpeech).toBe('noun')
      expect(call.speaker).toBe('Inspizient')
      expect(call.de).toMatch(/^Wo (ist|sind) /)
      expect(call.de.endsWith(` ${germanForm(item)}?`)).toBe(true)
      expect(call.en).toContain(item.en[0])
      expect(icon).toContain('<svg')
    }
    // The bubbles are labelled in English, so no two in a pack may read the same.
    expect(new Set(props.map((p) => p.item.en[0])).size).toBe(props.length)
  })

  it('leaves out a prop whose noun or call is missing', () => {
    const vocab = bundle.vocab.filter((v) => v.id !== 'vocab.technik.degen')
    const lines = bundle.lines.filter((l) => l.id !== `${CALL_PREFIX}brief`)
    const keys = packProps({ vocab, lines }, PACKS[0]).map((p) => p.key)
    expect(keys).toHaveLength(PACKS[0].props.length - 2)
    expect(keys).not.toContain('degen')
    expect(keys).not.toContain('brief')
  })

  it('keeps its calls out of the listening drill', () => {
    const ids = listeningPool(bundle).map((p) => p.id)
    expect(ids.some((id) => id.startsWith(CALL_PREFIX))).toBe(false)
    expect(ids).toContain('weg-zur-buehne.call.maske')
  })
})

describe('planRound', () => {
  it('calls each prop at most once, always among the bubbles, with no repeats', () => {
    for (const pack of PACKS) {
      const props = packProps(bundle, pack)
      const calls = planRound(props, seededRandom(3))
      expect(calls).toHaveLength(Math.min(CALLS_PER_ROUND, props.length))
      expect(new Set(calls.map((c) => c.prop)).size).toBe(calls.length)
      for (const { prop, bubbles } of calls) {
        expect(bubbles).toContain(prop)
        expect(bubbles).toHaveLength(BUBBLES)
        expect(new Set(bubbles).size).toBe(BUBBLES)
      }
    }
  })
})

it('gives each call less time than the last, down to a minimum', () => {
  expect(timeLimit(0)).toBe(START_MS)
  expect(timeLimit(1)).toBeLessThan(START_MS)
  expect(timeLimit(50)).toBe(MIN_MS)
})
