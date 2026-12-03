import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../../content/schema'
import { seededRandom } from '../registry'
import { gapLine, LINES_PER_ROUND, OPTION_COUNT, patternLines, planRound, taughtPatternIds } from './lines'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../../content/bundle.json'), 'utf8')) as ContentBundle
const grammarLessons = bundle.lessons.filter((l) => l.type === 'grammar')
const completed = (...ids: string[]) => ids.map((id) => ({ id, status: 'completed' as const }))
const gapped = (de: string, patternId = '') => {
  const line = gapLine(de, { patternId, random: seededRandom(1) })!
  return { gap: `${line.before ? line.before + ' ' : ''}[${line.answer}]${line.after}`, options: [...line.options].sort() }
}

describe('gapLine', () => {
  it('gaps the verb of a Sie-imperative, with other forms of it as decoys', () => {
    expect(gapped('Warten Sie bitte einen Moment!', 'grammar.sie-imperativ')).toEqual({
      gap: '[Warten] Sie bitte einen Moment!',
      options: ['Warte', 'Warten', 'Wartet', 'Wart'].sort(),
    })
    expect(gapped('Seien Sie bitte pünktlich!', 'grammar.sie-imperativ').options).toEqual(['Sei', 'Seid', 'Seien', 'Sind'])
    expect(gapped('Bitte setzen Sie sich!', 'grammar.sie-imperativ').gap).toBe('Bitte [setzen] Sie sich!')
  })

  it('gaps the ending of a polite request', () => {
    expect(gapped('Könnten Sie das bitte noch einmal spielen?', 'grammar.hoefliche-bitten')).toEqual({
      gap: '[Könnten] Sie das bitte noch einmal spielen?',
      options: ['Könnte', 'Könnten', 'Könntest', 'Könntet'],
    })
    expect(gapped('Ich hätte gern ein Glas Wasser.', 'grammar.hoefliche-bitten').gap).toBe('Ich [hätte] gern ein Glas Wasser.')
  })

  it('gaps the article after a preposition: its case ending', () => {
    const dative = gapped('Ich probe heute mit dem Regisseur.')
    expect(dative.gap).toBe('Ich probe heute mit [dem] Regisseur.')
    // Three of the other four definite articles.
    expect(dative.options).toContain('dem')
    for (const o of dative.options) expect(['der', 'die', 'das', 'den', 'dem']).toContain(o)
    expect(gapped('Ich warte seit einer Stunde.').gap).toBe('Ich warte seit [einer] Stunde.')
  })

  it('never offers dem and den against each other before a noun ending in -n', () => {
    // `mit den Dirigenten` (dative plural of a weak noun) is correct German too.
    expect(gapped('Um zehn habe ich Probe mit dem Dirigenten.')).toEqual({
      gap: 'Um zehn habe ich Probe mit [dem] Dirigenten.',
      options: ['das', 'dem', 'der', 'die'],
    })
    expect(gapped('Ich spreche mit den Kollegen.').options).not.toContain('dem')
  })

  it('gaps a dative contraction, without its correct uncontracted form as a decoy', () => {
    const zur = gapped('Wie komme ich zur Kantine?')
    expect(zur.gap).toBe('Wie komme ich [zur] Kantine?')
    expect(zur.options).toContain('zur')
    for (const o of zur.options) expect(['zur', 'zum', 'zu den', 'zu die', 'zu das']).toContain(o)
    const vom = gapped('Ich komme gerade vom Pförtner.')
    expect(vom.gap).toBe('Ich komme gerade [vom] Pförtner.')
    for (const o of vom.options) expect(['vom', 'von der', 'von den', 'von die', 'von das']).toContain(o)
    expect(gapped('Gehen Sie bitte zur Maske!').gap).toBe('Gehen Sie bitte [zur] Maske!')
    // `zu den Dirigenten` is correct too, so it is not offered.
    expect(gapped('Ich gehe zum Dirigenten.').options).not.toContain('zu den')
  })

  it("gaps a verb's ending after ich when nothing else fits", () => {
    expect(gapped('Ich komme gerade aus Berlin.')).toEqual({
      gap: 'Ich [komme] gerade aus Berlin.',
      options: ['komme', 'kommen', 'kommst', 'kommt'],
    })
    expect(gapped('Wie komme ich nach Hause?').gap).toBe('Wie [komme] ich nach Hause?')
  })

  it("prefers the pattern's own form, and otherwise the default order", () => {
    // An imperative with an article after a preposition: the imperative lesson gaps the verb,
    // any other pattern the article.
    expect(gapped('Legen Sie den Brief bitte auf den Tisch!', 'grammar.sie-imperativ').gap).toBe('[Legen] Sie den Brief bitte auf den Tisch!')
    expect(gapped('Legen Sie den Brief bitte auf den Tisch!', 'grammar.wechselpraepositionen').gap).toBe('Legen Sie den Brief bitte auf [den] Tisch!')
  })

  it('returns null when no word can be gapped', () => {
    expect(gapLine('Toi, toi, toi!')).toBeNull()
  })
})

describe('patternLines', () => {
  it('gaps every authored grammar line, with four different options including the answer', () => {
    for (const pattern of bundle.grammar) {
      const lines = patternLines(pattern, seededRandom(3))
      expect(lines.length, pattern.id).toBe(new Set([...pattern.examples.map((e) => e.de), ...pattern.variations.map((v) => v.answers[0])]).size)
      for (const line of lines) {
        expect(line.options).toHaveLength(OPTION_COUNT)
        expect(new Set(line.options).size).toBe(OPTION_COUNT)
        expect(line.options).toContain(line.answer)
        expect(`${line.before ? line.before + ' ' : ''}${line.answer}${line.after}`).toBe(line.de)
        expect(line.cue).toBeTruthy()
        expect(line.cue).not.toMatch(/\)$/)
      }
    }
  })

  it('gaps an article or a contraction in every dative-preposition line', () => {
    const dative = bundle.grammar.find((g) => g.id === 'grammar.dativ-praepositionen')!
    const lines = patternLines(dative, seededRandom(3))
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      expect(['der', 'die', 'das', 'den', 'dem', 'ein', 'eine', 'einen', 'einem', 'einer', 'zum', 'zur', 'vom', 'beim'], line.de).toContain(
        line.answer.toLocaleLowerCase('de'),
      )
    }
  })
})

describe('taughtPatternIds', () => {
  it('is the patterns of completed grammar lessons, in course order', () => {
    expect(taughtPatternIds(bundle, [])).toEqual([])
    const [first, second] = grammarLessons
    expect(taughtPatternIds(bundle, [...completed(second.id, first.id), { id: grammarLessons[2].id, status: 'started' }])).toEqual([
      first.itemIds[0],
      second.itemIds[0],
    ])
    // Completed lessons of other types teach no grammar.
    expect(taughtPatternIds(bundle, completed(bundle.lessons.find((l) => l.type === 'vocab')!.id))).toEqual([])
  })
})

describe('planRound', () => {
  it('draws only from taught patterns, each line once, at most a round', () => {
    expect(planRound(bundle, [], seededRandom(1))).toEqual([])
    const first = grammarLessons[0]
    const round = planRound(bundle, completed(first.id), seededRandom(1))
    expect(round).toHaveLength(LINES_PER_ROUND)
    expect(new Set(round.map((l) => l.patternId))).toEqual(new Set(first.itemIds))
    expect(new Set(round.map((l) => l.de)).size).toBe(round.length)
    const all = planRound(bundle, completed(...grammarLessons.map((l) => l.id)), seededRandom(1), 1000)
    expect(new Set(all.map((l) => l.patternId)).size).toBe(grammarLessons.length)
  })

  it('is the same for the same random source', () => {
    const progress = completed(...grammarLessons.map((l) => l.id))
    expect(planRound(bundle, progress, seededRandom(9))).toEqual(planRound(bundle, progress, seededRandom(9)))
  })
})
