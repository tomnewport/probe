/**
 * A small offline spelling check for the learner's German replies (#232). There is no full
 * dictionary in the app, so an unknown word is not an error in itself: it is reported only when
 * it is a typical misspelling of a word the course uses (a missing umlaut, a doubled or single
 * letter, `ie`/`ei`, a silent `h`, two letters swapped). Endings are left to the grammar check.
 */
import type { ContentBundle } from '../content/schema'

export interface SpellingIssue {
  start: number
  end: number
  correction: string
  explanation: string
}

type GermanContent = Pick<ContentBundle, 'vocab' | 'grammar' | 'conversations' | 'stories' | 'lessons'> & Partial<Pick<ContentBundle, 'lines'>>

/** All the correct German in the content, as the words the check knows. */
export function germanTexts(bundle: GermanContent): string[] {
  const scene = (r: { scene?: { lines: { de: string }[] } }) => r.scene?.lines.map((l) => l.de) ?? []
  return [
    ...bundle.vocab.flatMap((v) => [v.de, v.plural ?? '', ...(v.alternatives?.de ?? [])]),
    ...bundle.grammar.flatMap((g) => [...g.examples.map((e) => e.de), ...g.variations.flatMap((v) => v.answers), ...scene(g)]),
    ...bundle.conversations.flatMap((c) => [c.prompt, ...c.modelAnswers, ...(c.replies ?? []).map((r) => r.label), ...scene(c)]),
    ...bundle.stories.flatMap((s) => [s.title, ...s.paragraphs]),
    ...(bundle.lines ?? []).map((l) => l.de),
    ...bundle.lessons.flatMap(scene),
  ]
}

/** Common words that may not be in the course, so they are known and can be suggested. */
const COMMON_WORDS = `ich du er sie es wir ihr mich dich ihn uns euch mir dir ihm ihnen sich mein dein sein unser
  und oder aber denn weil dass wenn ob obwohl als wie nicht kein keine nichts etwas alles viel viele wenig mehr sehr zu
  heute morgen gestern jetzt später früher schon noch immer nie manchmal oft bald gleich sofort leider vielleicht
  natürlich gern gerne danke bitte ja nein doch hier dort da oben unten links rechts vorne hinten drinnen draußen
  wo wann was wer warum woher wohin welche für über unter vor hinter zwischen gegen ohne während wegen
  möchte möchten möchtest könnte könnten können würde würden müssen müsste dürfen dürfte hätte hätten wäre wären
  habe haben hat hatte bin bist ist sind war waren werde wird werden wurde kann konnte muss musste soll sollte will wollte mochte darf durfte
  gehen gehe geht kommen komme kommt fahren fahre fährt hören höre verstehen verstehe wissen weiß heißen heiße heißt
  sprechen spreche spricht fragen frage brauchen brauche finden finde nehmen nehme suchen suche warten warte
  anfangen beginnen beginne zurück gut schlecht schön schnell langsam groß klein neu alt spät früh fertig krank müde
  nächste nächsten letzte letzten erste zweite dritte fünf zwölf zwanzig dreißig fünfzehn Entschuldigung Verspätung
  Bühne Tür Frühstück Schlüssel Rücken Straße Fuß Grüße Übung Stück Büro Küche Gepäck Kostüm Sänger Sängerin
  Masse Massen Kasse Klasse Tasse Hütte Hüte Miete Mitte bieten bitten Betten beten offen Ofen Schal Schall Stelle Stil Stiel Lied Lid
  Wagen wagen Zuge Zug fallen fahlen Ruhe Rate Ratte Wunde Hunde Kunde Söhne Sohn Töchter Tochter Väter Brüder Mütter
  drucken drücken zahlen zählen fordern fördern lauten läuten Fall Fälle Saal Säle Platz Plätze Satz Sätze Ton Töne
  Schuhe schuhe Sohle Sole wieder wider seid seit Leere Lehre Meer Mal Maler Tag Tage tagen Boten Boden Buch Bücher fuhr fuhren führen
  Name sitzen sitze sitzt siezen setzen Fahrt Fahrten Wien Wein Berlin Köln Hamburg München Dresden Leipzig Stuttgart Frankfurt Maß Maße Tonne
  Reise Reis reisen reißen leise Kurs Kreis Presse Ecke Eck Decke Sack Socke Backe backen packen Paket Akte Text Test Rest Ruf rufen Hilfe nahm nahmen Rat Rad Bar Bahr Bus Buse Busse wohl wollen Wolle wahr`

/**
 * What a learner typically gets wrong, one at a time: each maps both spellings to the same text.
 * Only one kind of slip is allowed per word, so real words that are merely alike don't match
 * (`sitzen` is not a misspelt `siezen`).
 */
const SLIPS: readonly ((word: string) => string)[] = [
  (w) => w.replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u'),
  (w) => w.replace(/ß/g, 'ss'),
  (w) => w.replace(/ck/g, 'k').replace(/tz/g, 'z').replace(/([^aeiouäöü])\1+/g, '$1'),
  (w) => w.replace(/ie/g, 'i'),
  (w) => w.replace(/([aeiouäöü])h(?=[^aeiouäöü]|$)/g, '$1'),
]

/** Whether `a` and `b` differ only in their grammatical ending. */
function sameStem(a: string, b: string): boolean {
  let shared = 0
  while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared++
  return /^(?:|e|n|en|er|es|em|s|r|m|t|st|te|ten)$/.test(a.slice(shared)) && /^(?:|e|n|en|er|es|em|s|r|m|t|st|te|ten)$/.test(b.slice(shared))
}

/** One swap of neighbours, or one letter missing or extra, away from both ends of the word. */
function oneSlip(a: string, b: string): boolean {
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  if (start === 0) return false
  if (a.length === b.length) {
    return a[start] === b[start + 1] && a[start + 1] === b[start] && a.slice(start + 2) === b.slice(start + 2)
  }
  if (Math.abs(a.length - b.length) !== 1) return false
  const [long, short] = a.length > b.length ? [a, b] : [b, a]
  return short.length - start >= 2 && long.slice(start + 1) === short.slice(start)
}

const WORD = /\p{L}+/gu
/** A name may follow, and names have no fixed spelling. */
const BEFORE_NAME = new Set(['herr', 'herrn', 'frau', 'heiße', 'heißt', 'name'])

/** Builds a spelling check that knows the words of `texts` and `extra`. */
export function createSpellingChecker(texts: readonly string[], extra: readonly string[] = []): (text: string) => SpellingIssue[] {
  // Lower case → the spelling to suggest (a noun's capital wins only if the word is never lower case).
  const known = new Map<string, string>()
  for (const source of [...texts, ...extra, COMMON_WORDS]) {
    for (const [word] of source.normalize('NFC').matchAll(WORD)) {
      const lower = word.toLowerCase()
      if (word === lower || !known.has(lower)) known.set(lower, word)
    }
  }
  const indexes = SLIPS.map((slip) => {
    const index = new Map<string, string[]>()
    for (const lower of known.keys()) index.set(slip(lower), [...(index.get(slip(lower)) ?? []), lower])
    return { slip, index }
  })
  const long = [...known.keys()].filter((k) => k.length >= 6)

  /** `fits` rules out words that can't be meant here, e.g. a verb for a capitalised noun. */
  const suggest = (lower: string, fits: (candidate: string) => boolean): string | undefined => {
    const plausible = (k: string) => !sameStem(lower, k) && fits(k)
    const alike = new Set(indexes.flatMap(({ slip, index }) => index.get(slip(lower)) ?? []).filter(plausible))
    if (alike.size > 0) return alike.size === 1 ? [...alike][0] : undefined
    if (lower.length < 6) return undefined
    const near = long.filter((k) => (k.length === lower.length || Math.min(k.length, lower.length) >= 7) && oneSlip(lower, k) && plausible(k))
    return near.length === 1 ? near[0] : undefined
  }

  return (text) => {
    const issues: SpellingIssue[] = []
    let previous = ''
    for (const match of text.matchAll(WORD)) {
      const word = match[0]
      const lower = word.toLowerCase()
      const afterName = BEFORE_NAME.has(previous)
      previous = lower
      if (word.length < 3 || afterName || known.has(lower)) continue
      // `Buehne` for `Bühne` is a correct way to type it without the key.
      if (known.has(lower.replace(/ae/g, 'ä').replace(/oe/g, 'ö').replace(/ue/g, 'ü')) || known.has(lower.replace(/ss/g, 'ß'))) continue
      const sentenceStart = /(?:^|[.!?:„“"]\s*)$/.test(text.slice(0, match.index))
      const noun = word !== lower && !sentenceStart
      const suggestion = suggest(lower, (k) => {
        // A capital inside a sentence is a noun; and an umlaut the learner typed was meant.
        if (noun && known.get(k) === k) return false
        return !/[äöü]/.test(lower) || /[äöü]/.test(k)
      })
      if (!suggestion) continue
      const spelling = known.get(suggestion)!
      const correction = /^\p{Lu}/u.test(word) ? spelling[0].toUpperCase() + spelling.slice(1) : spelling
      issues.push({
        start: match.index,
        end: match.index + word.length,
        correction,
        explanation: `Check the spelling: did you mean ‘${correction}’?`,
      })
    }
    return issues
  }
}
