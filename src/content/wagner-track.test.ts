import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadContentFile } from './validate'
import type { VocabItem } from './schema'
import { germanNumber, prefixPairs } from './track-helpers'

// The Wagner repertoire pack (#67, epic #65): markings, text work, music language, Fach,
// props and stage safety, and Ring logistics.
const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const track = bundle.tracks.find((t) => t.id === 'wagner')!
const lessons = track.lessonIds.map((id) => bundle.lessons.find((l) => l.id === id)!)
const vocab = new Map(bundle.vocab.map((v) => [v.id, v]))
const itemsOf = (id: string): VocabItem[] => lessons.find((l) => l.id === id)!.itemIds.map((i) => vocab.get(i)!)
const germanOf = (id: string) => itemsOf(id).map((v) => v.de)
const items = [...new Map(lessons.filter((l) => l.type === 'vocab').flatMap((l) => l.itemIds).map((id) => [id, vocab.get(id)!])).values()]
// Items written for this pack; the rest are reused from earlier tracks (e.g. breiter, markieren, zurückhaltend).
const own = items.filter((v) => /^(vocab|phrase)\.wagner\./.test(v.id))

describe('Wagner track', () => {
  it('has vocab lessons for the rehearsal areas in the plan', () => {
    expect(track.title).toBe('Wagner')
    for (const area of ['zeichen', 'text', 'musik', 'fach', 'requisiten', 'buehne', 'logistik']) {
      expect(track.lessonIds.some((id) => id.startsWith(`wagner.${area}.`)), area).toBe(true)
    }
  })

  it('includes the Evening Star score lesson and its synthesised audio in Wagner', () => {
    const lesson = lessons.find((l) => l.id === 'wagner.zeichen.abendstern')
    expect(lesson).toMatchObject({ type: 'score', itemIds: ['score.tannhauser.abendstern'] })
    const excerpt = bundle.scores.find((score) => score.id === lesson?.itemIds[0])
    expect(excerpt?.markings?.map((marking) => marking.markingId)).toEqual(['dynamic-p', 'dim-6', 'dynamic-pp'])
    expect(bundle.audio.find((audio) => audio.id === excerpt?.audioId)).toMatchObject({
      source: 'synthesized', file: 'audio/wagner/abendstern.mp3',
    })
  })

  it('covers the markings named in the plan, with the Tristan and Meistersinger prelude markings', () => {
    expect(germanOf('wagner.zeichen.vocab')).toEqual(
      expect.arrayContaining(['breiter', 'zurückhaltend', 'belebend', 'zart', 'ausdrucksvoll', 'schmachtend', 'bewegt']),
    )
    expect(germanOf('wagner.zeichen.phrasen')).toEqual(expect.arrayContaining(['Langsam und schmachtend', 'Sehr mäßig bewegt']))
    expect(vocab.get('phrase.wagner.langsam-und-schmachtend')!.notes).toMatch(/Tristan/)
    expect(vocab.get('phrase.wagner.sehr-maessig-bewegt')!.notes).toMatch(/Meistersinger/)
  })

  it('feeds Tap a marking: every marking word has a rehearsal usage phrase, named in its notes or linked by a score', () => {
    const usages = itemsOf('wagner.zeichen.phrasen')
    for (const v of usages) expect(v.partOfSpeech, v.id).toBe('phrase')
    // Words a score already links (e.g. main's vocab.zurueckhaltend in Abendlied) carry their
    // usage in the marking's usageId; the card shows it there, so the notes needn't repeat it.
    const linkedUsage = new Map(bundle.scores.flatMap((s) => s.markings ?? []).map((m) => [m.vocabId, m.usageId]))
    for (const word of itemsOf('wagner.zeichen.vocab')) {
      expect(word.partOfSpeech, word.id).not.toBe('phrase')
      expect(
        usages.some((u) => word.notes?.includes(u.de) || linkedUsage.get(word.id) === u.id),
        `${word.id} names, or a score links it to, one of the usage phrases`,
      ).toBe(true)
    }
    // The reused score-marking card is the lesson's zurückhaltend, not a second card for it.
    expect(itemsOf('wagner.zeichen.vocab').filter((v) => v.de === 'zurückhaltend').map((v) => v.id)).toEqual([
      'vocab.zurueckhaltend',
    ])
  })

  it('covers text work, music language, Fach and logistics as in the plan', () => {
    expect(germanOf('wagner.text.vocab')).toEqual(expect.arrayContaining(['Konsonant', 'Stabreim', 'Textverständlichkeit']))
    expect(germanOf('wagner.text.phrasen')).toEqual(
      expect.arrayContaining(['Mehr Text', 'Die Konsonanten früher', 'Das ist Sprechen auf Ton']),
    )
    expect(germanOf('wagner.musik.vocab')).toEqual(expect.arrayContaining(['Leitmotiv', 'Motiv', 'Vorspiel', 'Szene']))
    expect(germanOf('wagner.musik.phrasen').some((de) => de.includes('über das Orchester'))).toBe(true)
    expect(itemsOf('wagner.musik.phrasen').some((v) => v.id === 'phrase.markieren')).toBe(true)
    expect(germanOf('wagner.fach.vocab')).toEqual(
      expect.arrayContaining([
        'Heldentenor',
        'Hochdramatische',
        'Jugendlich-Dramatische',
        'Heldenbariton',
        'Charaktertenor',
        'Spielalt',
      ]),
    )
    expect(germanOf('wagner.logistik.vocab')).toEqual(expect.arrayContaining(['Ring-Zyklus', 'Aufzug', 'Pause', 'Einspringer']))
  })

  it('feeds Requisiten-Jagd: the Ring pack is one-word props, each with its article and plural', () => {
    const props = itemsOf('wagner.requisiten.vocab')
    for (const v of props) {
      expect(v.partOfSpeech, v.id).toBe('noun')
      expect(v.de, v.id).toMatch(/^\p{Lu}\p{Ll}+$/u)
      expect(v.plural, v.id).toBeDefined()
    }
    // The mock-up's props, with the articles they join the review deck with.
    const withArticle = props.map((v) => `${v.article} ${v.de}`)
    expect(withArticle).toEqual(
      expect.arrayContaining(['das Schwert', 'der Speer', 'der Helm', 'der Amboss', 'der Ring', 'das Horn', 'der Trank']),
    )
  })

  it('covers the stage and safety vocabulary named in the plan, with safety calls', () => {
    expect(germanOf('wagner.buehne.vocab')).toEqual(
      expect.arrayContaining(['Versenkung', 'Flugwerk', 'Nebel', 'Dampf', 'Feuer', 'Pyrotechnik', 'Brandschutz', 'Drehbühne']),
    )
    expect(itemsOf('wagner.buehne.phrasen').length).toBeGreaterThanOrEqual(5)
  })

  it('feeds Takt-Schlange: bar references with four-digit bars, spoken forms spelt out correctly', () => {
    const refs = itemsOf('wagner.takte.phrasen')
    expect(refs.length).toBeGreaterThanOrEqual(5)
    for (const v of refs) {
      const bars = [...v.de.matchAll(/\d+/g)].map((m) => Number(m[0]))
      expect(bars.length, v.id).toBeGreaterThan(0)
      for (const bar of bars) {
        expect(bar, v.id).toBeGreaterThanOrEqual(1000)
        expect(v.notes, v.id).toContain(germanNumber(bar))
      }
      // The notes are the phrase with each number written out.
      expect(v.notes, v.id).toBe(`${v.de.replace(/\d+/g, (d) => germanNumber(Number(d)))}.`.replace(/^./, (c) => c.toUpperCase()))
    }
    // Includes the siebzehn/siebzig sound-alike pair.
    expect(refs.some((v) => /\b\d\d17\b/.test(v.de) && /\b\d\d70\b/.test(v.de))).toBe(true)
  })

  it('flags every quotation attributed to Wagner as unverified, in the item and its lesson', () => {
    const quoted = own.filter((v) => /„[^“]+“/.test(v.notes ?? '') && /Wagner/.test(v.notes ?? ''))
    expect(quoted.map((v) => v.id)).toContain('vocab.wagner.deutlichkeit')
    for (const v of quoted) {
      expect(v.notes, v.id).toMatch(/Unverified quotation/)
      const lesson = lessons.find((l) => l.itemIds.includes(v.id))!
      expect(lesson.nativeCheck?.notes, lesson.id).toMatch(/Unverified quotation/)
    }
  })

  it('gives every noun a plural or a note, and every new card a distinct prompt in each direction', () => {
    for (const v of items.filter((v) => v.partOfSpeech === 'noun')) expect(v.plural ?? v.notes, v.id).toBeDefined()
    const others = bundle.vocab.filter((v) => !own.includes(v))
    // Aufzug is a lift in Ankommen and an act here; its note says so.
    const homographs = new Set(['vocab.wagner.aufzug'])
    expect(vocab.get('vocab.wagner.aufzug')!.notes).toMatch(/lift/)
    for (const v of own) {
      expect(new Set(v.en).size, v.id).toBe(v.en.length)
      expect(prefixPairs(v.en), v.id).toEqual([])
      expect([...own, ...others].filter((o) => o !== v && o.en[0] === v.en[0]).map((o) => o.id), v.id).toEqual([])
      if (homographs.has(v.id)) continue
      expect([...own, ...others].filter((o) => o !== v && o.de === v.de).map((o) => o.id), v.id).toEqual([])
    }
  })

  it('leaves final punctuation off phrases and marks phrases, and only phrases, with a phrase. id', () => {
    for (const v of items) {
      expect(v.partOfSpeech === 'phrase', v.id).toBe(v.id.startsWith('phrase.'))
      if (v.partOfSpeech !== 'phrase') continue
      expect(v.de, v.id).not.toMatch(/[.!?]$/)
      for (const en of v.en) expect(en, v.id).not.toMatch(/[.!?]$/)
    }
  })

  it('notes a pending native-speaker check on every lesson until someone has reviewed it', () => {
    for (const l of lessons) expect(l.nativeCheck?.status, l.id).toMatch(/^(pending|checked)$/)
  })
})

describe('germanNumber', () => {
  it('writes bar numbers as one word', () => {
    expect(germanNumber(17)).toBe('siebzehn')
    expect(germanNumber(70)).toBe('siebzig')
    expect(germanNumber(21)).toBe('einundzwanzig')
    expect(germanNumber(101)).toBe('hunderteins')
    expect(germanNumber(1001)).toBe('tausendeins')
    expect(germanNumber(1162)).toBe('tausendeinhundertzweiundsechzig')
    expect(germanNumber(1284)).toBe('tausendzweihundertvierundachtzig')
    expect(germanNumber(2000)).toBe('zweitausend')
    expect(() => germanNumber(0)).toThrow(RangeError)
  })
})
