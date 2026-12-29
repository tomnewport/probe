/**
 * An offline, rule-based grammar check for the learner's own German replies (issue #169).
 *
 * It looks only for errors it can be sure of, and says nothing when unsure:
 * - article and possessive agreement with the noun's gender (`meinen Handy` → `mein Handy`),
 * - the case a preposition takes (`mit den Dirigenten` is fine, `für dem Gast` → `für den Gast`),
 * - adjective endings after an article (`einen neue Ausweis` → `einen neuen Ausweis`),
 * - weak masculine nouns (`mit dem Dirigent` → `mit dem Dirigenten`),
 * - `ich`, `du`, `er` and `wir` with forms of common irregular and modal verbs (`ich sind` → `ich bin`),
 * - capitalised nouns after an article,
 * - an article left in before welch- (`an der welchen Bühne` → `auf welcher Bühne`),
 * - `an` for `auf` with the stage and the schedule, and a missing article (`ab Auftakt`),
 * - the accusative after verbs that take the dative (`es passt mich` → `es passt mir`),
 * - word order (`./word-order`) and, given the course's German, spelling (`./spelling`).
 *
 * A noun it doesn't know (or a plural it can't place) is skipped, so a correct reply that
 * differs from the model answers gets no feedback. It doesn't judge whether the reply fits.
 */
import type { VocabItem } from '../content/schema'
import { createSpellingChecker } from './spelling'
import { checkWordOrder, KNOWN_VERBS } from './word-order'

export type Gender = 'm' | 'f' | 'n'
type Case = 'nom' | 'acc' | 'dat' | 'gen'
/** A noun phrase reading: a gender (or plural) and a case. */
type Reading = { g: Gender | 'pl'; c: Case }

export interface GrammarIssue {
  /** The words as the learner wrote them. */
  original: string
  /** The suggested correction of those words. */
  correction: string
  /** A short explanation, in English. */
  explanation: string
  /**
   * Character offsets in the checked text. `original` is that stretch of it, except that spelling
   * and grammar already corrected there are shown corrected in a word-order issue.
   */
  start: number
  end: number
}

export interface GrammarFeedback {
  issues: GrammarIssue[]
  /** The whole reply with every correction applied (the reply itself when there are none). */
  corrected: string
}

export type GrammarChecker = (text: string) => GrammarFeedback

// ---------------------------------------------------------------------------------------
// Noun lexicon

/**
 * Common nouns by gender, beyond the course vocabulary. Words that are ambiguous in gender
 * (der/die Leiter, der/das Teil, …) are left out on purpose: an unknown noun is skipped.
 */
const BUILT_IN_NOUNS: Record<Gender, string> = {
  m: `Abend Anruf Apfel Arzt Ausweis Bahnhof Baum Beruf Besuch Bleistift Brief Bruder Bus Computer
    Dank Fehler Film Fisch Freund Garten Gang Geburtstag Hund Kaffee Kalender Kollege Koffer Kopf
    Kuchen Kurs Laden Lehrer Löffel Mann Mantel Markt Monat Morgen Mund Name Nachmittag Name Ort
    Pass Platz Plan Preis Raum Regen Rock Saal Sänger Schal Schrank Schuh Sohn Sopran Spiegel Stift
    Stuhl Supermarkt Tag Tee Termin Tenor Tisch Text Titel Traum Urlaub Vater Vormittag Wagen Weg
    Wein Wunsch Zettel Zug Zahn Herr Mensch Kunde Junge Student Patient Assistent Bariton Bass Alt
    Mezzosopran Chor Musiker Sänger Schauspieler Kostümbildner Intendant Souffleur Applaus Vorhang
    Eingang Ausgang Flur Keller Parkplatz Schreibtisch Drucker Bildschirm Moment Grund Satz Fall
    Hals Husten Schnupfen Rücken Bauch Finger Fuß Arm Körper Atem Ton Klang Rhythmus Akkord Chef
    Montag Dienstag Mittwoch Donnerstag Freitag Samstag Sonntag Januar Februar März April Mai Juni
    Juli August September Oktober November Dezember Sommer Winter Herbst Frühling Kollege Nachbar
    Partner Kuli Rucksack Schirm Zucker Saft Käse Salat Teller Becher Auftakt Pianist Solist Cellist
    Komponist Regieassistent Statist Chorist Repetent Agent Produzent Tourist`,
  f: `Adresse Antwort Arbeit Bank Bitte Blume Brille Bühne Dame Dusche Ecke Email E-Mail Erkältung
    Familie Farbe Flasche Frage Frau Freundin Garderobe Hand Hilfe Hose Idee Jacke Karte Katze
    Kirche Klasse Kollegin Küche Lampe Liste Luft Lust Maske Minute Miete Mitte Musik Mutter
    Nacht Nase Nachricht Nummer Oper Orchesterprobe Partitur Pause Person Pforte Post Probe Rolle
    Rechnung Regie Reise Sache Schule Schwester Seite Sekunde Sopranistin Sängerin Stadt Stimme
    Straße Stunde Szene Tasche Tante Tasse Telefonnummer Toilette Treppe Tür Uhr Uhrzeit Vorstellung
    Wand Woche Wohnung Zeit Zeitung Zahl Kantine Tochter Schwester Kollegin Freundin Kreide Arie
    Ouvertüre Kadenz Note Melodie Tonart Strophe Zeile Probenzeit Fahrkarte Haltestelle Kasse
    Kopfschmerztablette Tablette Apotheke Ärztin Krankheit Gesundheit Besserung Grippe Erkältung
    Temperatur Woche Heizung Tasche Schere Brücke Kamera Mail Ansage Durchsage Anmeldung
    Information Verspätung Änderung Absage Zusage Unterschrift Bescheinigung Bestätigung`,
  n: `Auto Bad Bett Bild Blatt Brot Buch Büro Café Datum Ding Dorf Ei Ende Essen Fahrrad Fenster
    Fest Fieber Foto Frühstück Geld Gepäck Gespräch Getränk Glas Handy Haus Heft Hemd Hotel Jahr
    Kind Kino Kleid Konzert Kostüm Krankenhaus Land Leben Lied Mädchen Messer Mittagessen Notenblatt
    Obst Papier Passfoto Problem Programm Rad Rathaus Restaurant Schild Smartphone Spiel Stück
    Taxi Telefon Theater Ticket Tier Wasser Wetter Wochenende Wort Zimmer Zentrum Abendessen
    Ensemble Orchester Klavier Instrument Lied Libretto Kostüm Opernhaus Formular Dokument
    Zeugnis Visum Konto Fach Wörterbuch Mikrofon Pult Notenpult Podium Publikum Tempo Solo Duett
    Finale Rezitativ Gewand Halstuch Taschentuch Medikament Bier Brötchen`,
}

/** Weak masculine nouns: `-n`/`-en` in every case but the nominative singular. */
const WEAK_NOUNS: Record<string, string> = {
  Herr: 'Herrn',
  Mensch: 'Menschen',
  Kollege: 'Kollegen',
  Kunde: 'Kunden',
  Junge: 'Jungen',
  Nachbar: 'Nachbarn',
  Name: 'Namen',
  Student: 'Studenten',
  Patient: 'Patienten',
  Assistent: 'Assistenten',
  Dirigent: 'Dirigenten',
  Inspizient: 'Inspizienten',
  Konsonant: 'Konsonanten',
  Intendant: 'Intendanten',
  Buchstabe: 'Buchstaben',
  Praktikant: 'Praktikanten',
  Pianist: 'Pianisten',
  Solist: 'Solisten',
  Cellist: 'Cellisten',
  Komponist: 'Komponisten',
  Regieassistent: 'Regieassistenten',
  Statist: 'Statisten',
  Chorist: 'Choristen',
  Repetent: 'Repetenten',
  Agent: 'Agenten',
  Produzent: 'Produzenten',
  Tourist: 'Touristen',
}

/** A known noun form: its lemma, gender and which readings the form itself allows. */
interface NounEntry {
  lemma: string
  gender: Gender
  /** Whether this form is also the plural (der Schlüssel / die Schlüssel). */
  maybePlural: boolean
  /** For a weak noun: whether this is the `-n` form (not the nominative singular). */
  weakOblique?: boolean
  weak?: boolean
}

/** Nouns that, written lower-case, are usually another word (`morgen`, `essen`, `alt`). */
const LOWER_CASE_HOMOGRAPHS = new Set(['alt', 'arm', 'bitte', 'dank', 'essen', 'fest', 'leben', 'morgen', 'recht', 'abend', 'ende', 'mittag', 'rad'])

const SEIN_FORMS = new Set(['ist', 'sind', 'war', 'waren', 'wäre', 'wären', 'sei'])

/** Masculine and neuter nouns with these endings usually have the same plural (der/die Lehrer). */
const SAME_PLURAL = /(er|el|en|chen|lein)$/

export interface GrammarCheckerOptions {
  /** Course vocabulary; its nouns (with their articles) are added to the built-in ones. */
  vocab?: readonly Pick<VocabItem, 'de' | 'partOfSpeech' | 'article'>[]
  /** Correct German to take known words from (`germanTexts`). Without it, spelling isn't checked. */
  texts?: readonly string[]
}

const ARTICLE_GENDER: Record<string, Gender> = { der: 'm', die: 'f', das: 'n' }

function buildLexicon(opts: GrammarCheckerOptions): Map<string, NounEntry> {
  const genders = new Map<string, Gender>()
  for (const g of ['m', 'f', 'n'] as const) {
    for (const word of BUILT_IN_NOUNS[g].split(/\s+/).filter(Boolean)) genders.set(word, g)
  }
  for (const item of opts.vocab ?? []) {
    if (item.partOfSpeech !== 'noun' || !item.article) continue
    // "die musikalische Probe": the noun is the last word, after lower-case adjectives. In a
    // name such as "der NV Bühne" (der Normalvertrag) the last word isn't the head noun, so skip it.
    const words = item.de.trim().split(/\s+/)
    const noun = words.pop()
    if (words.some((w) => /^[A-ZÄÖÜ]/.test(w))) continue
    if (noun && /^[A-ZÄÖÜ]/.test(noun)) genders.set(noun, ARTICLE_GENDER[item.article])
  }
  const lexicon = new Map<string, NounEntry>()
  for (const [lemma, gender] of genders) {
    const weak = gender === 'm' && lemma in WEAK_NOUNS
    lexicon.set(lemma.toLowerCase(), { lemma, gender, maybePlural: gender !== 'f' && !weak && SAME_PLURAL.test(lemma), weak })
    if (weak) lexicon.set(WEAK_NOUNS[lemma].toLowerCase(), { lemma, gender, maybePlural: true, weak, weakOblique: true })
  }
  return lexicon
}

/** Looks a noun up, falling back to the last part of a compound (`Passfoto` → `Foto`). */
function lookupNoun(lexicon: Map<string, NounEntry>, word: string): NounEntry | undefined {
  const lower = word.toLowerCase()
  const exact = lexicon.get(lower)
  if (exact) return exact
  // Compounds take the gender of their last part. A head of at least five letters and a
  // prefix of at least three keep out look-alikes (Legende is not a kind of Ende).
  for (let i = 3; i <= lower.length - 5; i++) {
    const head = lexicon.get(lower.slice(i))
    if (head && !head.weak) {
      const lemma = word.slice(0, i) + head.lemma.toLowerCase()
      return { ...head, lemma: lemma[0].toUpperCase() + lemma.slice(1) }
    }
  }
  return undefined
}

// ---------------------------------------------------------------------------------------
// Determiners

type DetKind = 'def' | 'ein' | 'der-word'
interface Determiner {
  kind: DetKind
  /** For ein-words and der-words, the stem the ending goes on (`mein`, `kein`, `dies`). */
  stem: string
  readings: Reading[]
}

const CASES: readonly Case[] = ['nom', 'acc', 'dat', 'gen']
const SLOTS: readonly (Gender | 'pl')[] = ['m', 'f', 'n', 'pl']

/** Endings by slot, in the order nom, acc, dat, gen. */
const DEF_FORMS: Record<Gender | 'pl', readonly string[]> = {
  m: ['der', 'den', 'dem', 'des'],
  f: ['die', 'die', 'der', 'der'],
  n: ['das', 'das', 'dem', 'des'],
  pl: ['die', 'die', 'den', 'der'],
}
const EIN_ENDINGS: Record<Gender | 'pl', readonly string[]> = {
  m: ['', 'en', 'em', 'es'],
  f: ['e', 'e', 'er', 'er'],
  n: ['', '', 'em', 'es'],
  pl: ['e', 'e', 'en', 'er'],
}
const DER_WORD_ENDINGS: Record<Gender | 'pl', readonly string[]> = {
  m: ['er', 'en', 'em', 'es'],
  f: ['e', 'e', 'er', 'er'],
  n: ['es', 'es', 'em', 'es'],
  pl: ['e', 'e', 'en', 'er'],
}

const EIN_STEMS = ['ein', 'kein', 'mein', 'dein', 'sein', 'ihr', 'unser', 'euer', 'eur']
const DER_WORD_STEMS = ['dies', 'jed', 'welch', 'jen']

function determinerForm(det: Determiner, slot: Gender | 'pl', c: Case): string {
  const i = CASES.indexOf(c)
  if (det.kind === 'def') return DEF_FORMS[slot][i]
  if (det.kind === 'der-word') return det.stem + DER_WORD_ENDINGS[slot][i]
  const stem = det.stem === 'euer' && EIN_ENDINGS[slot][i] ? 'eur' : det.stem === 'eur' && !EIN_ENDINGS[slot][i] ? 'euer' : det.stem
  return stem + EIN_ENDINGS[slot][i]
}

function parseDeterminer(word: string): Determiner | undefined {
  const lower = word.toLowerCase()
  const readings = (forms: (slot: Gender | 'pl', c: Case) => string, plural: boolean): Reading[] =>
    SLOTS.filter((s) => plural || s !== 'pl').flatMap((g) => CASES.filter((c) => forms(g, c) === lower).map((c) => ({ g, c })))
  if (['der', 'die', 'das', 'den', 'dem', 'des'].includes(lower)) {
    return { kind: 'def', stem: '', readings: readings((g, c) => DEF_FORMS[g][CASES.indexOf(c)], true) }
  }
  for (const stem of DER_WORD_STEMS) {
    if (!lower.startsWith(stem)) continue
    const det: Determiner = { kind: 'der-word', stem, readings: [] }
    det.readings = readings((g, c) => determinerForm(det, g, c), true)
    if (det.readings.length) return det
  }
  for (const stem of EIN_STEMS) {
    if (!lower.startsWith(stem)) continue
    const det: Determiner = { kind: 'ein', stem, readings: [] }
    det.readings = readings((g, c) => determinerForm(det, g, c), stem !== 'ein')
    if (det.readings.length) return det
  }
  return undefined
}

// ---------------------------------------------------------------------------------------
// Prepositions

const PREPOSITION_CASES: Record<string, readonly Case[]> = {
  // Accusative
  für: ['acc'], um: ['acc'], durch: ['acc'], ohne: ['acc'], gegen: ['acc'], bis: ['acc'],
  // Dative
  mit: ['dat'], nach: ['dat'], bei: ['dat'], seit: ['dat'], von: ['dat'], zu: ['dat'], aus: ['dat'], gegenüber: ['dat'], ab: ['dat'],
  // Two-way: where (dative) or where to (accusative); dative first, as the usual suggestion.
  in: ['dat', 'acc'], an: ['dat', 'acc'], auf: ['dat', 'acc'], über: ['dat', 'acc'], unter: ['dat', 'acc'],
  vor: ['dat', 'acc'], hinter: ['dat', 'acc'], neben: ['dat', 'acc'], zwischen: ['dat', 'acc'],
  // Genitive (the dative is common in speech, so allowed too).
  wegen: ['gen', 'dat'], trotz: ['gen', 'dat'], während: ['gen', 'dat'], statt: ['gen', 'dat'],
}

/** Contractions of a preposition with `dem`, `der` or `das`. */
const CONTRACTIONS: Record<string, { prep: string; article: string }> = {
  zum: { prep: 'zu', article: 'dem' },
  zur: { prep: 'zu', article: 'der' },
  beim: { prep: 'bei', article: 'dem' },
  im: { prep: 'in', article: 'dem' },
  am: { prep: 'an', article: 'dem' },
  vom: { prep: 'von', article: 'dem' },
  ins: { prep: 'in', article: 'das' },
  ans: { prep: 'an', article: 'das' },
  aufs: { prep: 'auf', article: 'das' },
  fürs: { prep: 'für', article: 'das' },
  ums: { prep: 'um', article: 'das' },
  durchs: { prep: 'durch', article: 'das' },
}

/** The contraction of `prep` + `article`, if German uses one. */
function contract(prep: string, article: string): string | undefined {
  return Object.entries(CONTRACTIONS).find(([, v]) => v.prep === prep && v.article === article)?.[0]
}

const CASE_NAMES: Record<Case, string> = { nom: 'nominative', acc: 'accusative', dat: 'dative', gen: 'genitive' }
const GENDER_NAMES: Record<Gender, string> = { m: 'masculine', f: 'feminine', n: 'neuter' }
const GENDER_ARTICLES: Record<Gender, string> = { m: 'der', f: 'die', n: 'das' }

// ---------------------------------------------------------------------------------------
// Adjectives

/** Adjectives that never take endings. */
const INVARIANT_ADJECTIVES = new Set(['super', 'prima', 'klasse', 'lila', 'rosa', 'extra', 'beige', 'orange'])
/** Words that may stand between an article and its adjective. */
const ADVERBS = new Set(['sehr', 'ganz', 'so', 'zu', 'ziemlich', 'echt', 'wirklich', 'besonders', 'etwas', 'nicht'])

/** The adjective ending after a definite article / der-word (weak) or an ein-word (mixed). */
function adjectiveEnding(kind: DetKind, slot: Gender | 'pl', c: Case): string {
  if (slot === 'pl' || c === 'dat' || c === 'gen') return 'en'
  if (c === 'acc' && slot === 'm') return 'en'
  if (kind !== 'ein' || slot === 'f') return 'e'
  return slot === 'm' ? 'er' : 'es'
}

/** Splits an inflected adjective into stem and ending (`neuen` → `neu` + `en`). */
function splitAdjective(word: string): { stem: string; ending: string } | undefined {
  if (INVARIANT_ADJECTIVES.has(word.toLowerCase()) || !/^[a-zäöüß]+$/.test(word)) return undefined
  const m = /^(.{2,}?)(em|en|er|es|e)$/.exec(word)
  return m ? { stem: m[1], ending: m[2] } : undefined
}

// ---------------------------------------------------------------------------------------
// Verbs

type Person = '1s' | '2s' | '3s' | '1p' | '2p' | '3p'
const PRONOUN_PERSONS: Record<string, Person> = { ich: '1s', du: '2s', er: '3s', wir: '1p' }

/**
 * Forms of common irregular and modal verbs: infinitive → person → forms. The same position in
 * each list is the same tense (present, past, Konjunktiv II, …), so a correction keeps the tense.
 */
const VERBS: Record<string, Partial<Record<Person, readonly string[]>>> = {
  sein: { '1s': ['bin', 'war', 'wäre', 'sei'], '2s': ['bist', 'warst', 'wärst', 'seist'], '3s': ['ist', 'war', 'wäre', 'sei'], '1p': ['sind', 'waren', 'wären', 'seien'] },
  haben: { '1s': ['habe', 'hatte', 'hätte', 'hab'], '2s': ['hast', 'hattest', 'hättest'], '3s': ['hat', 'hatte', 'hätte', 'hat', 'habe'], '1p': ['haben', 'hatten', 'hätten'] },
  können: { '1s': ['kann', 'konnte', 'könnte'], '2s': ['kannst', 'konntest', 'könntest'], '3s': ['kann', 'konnte', 'könnte'], '1p': ['können', 'konnten', 'könnten'] },
  müssen: { '1s': ['muss', 'musste', 'müsste'], '2s': ['musst', 'musstest', 'müsstest'], '3s': ['muss', 'musste', 'müsste'], '1p': ['müssen', 'mussten', 'müssten'] },
  wollen: { '1s': ['will', 'wollte'], '2s': ['willst', 'wolltest'], '3s': ['will', 'wollte'], '1p': ['wollen', 'wollten'] },
  möchten: { '1s': ['möchte'], '2s': ['möchtest'], '3s': ['möchte'], '1p': ['möchten'] },
  dürfen: { '1s': ['darf', 'durfte', 'dürfte'], '2s': ['darfst', 'durftest', 'dürftest'], '3s': ['darf', 'durfte', 'dürfte'], '1p': ['dürfen', 'durften', 'dürften'] },
  sollen: { '1s': ['soll', 'sollte'], '2s': ['sollst', 'solltest'], '3s': ['soll', 'sollte'], '1p': ['sollen', 'sollten'] },
  werden: { '1s': ['werde', 'wurde', 'würde'], '2s': ['wirst', 'wurdest', 'würdest'], '3s': ['wird', 'wurde', 'würde', 'werde'], '1p': ['werden', 'wurden', 'würden'] },
  wissen: { '1s': ['weiß', 'wusste'], '2s': ['weißt', 'wusstest'], '3s': ['weiß', 'wusste'], '1p': ['wissen', 'wussten'] },
  mögen: { '1s': ['mag', 'mochte'], '2s': ['magst', 'mochtest'], '3s': ['mag', 'mochte'], '1p': ['mögen', 'mochten'] },
}
/** Second person plural forms: recognised as verbs, never suggested (`ihr` isn't checked). */
const OTHER_FORMS: Record<string, readonly string[]> = {
  sein: ['seid', 'wart'], haben: ['habt', 'hattet'], können: ['könnt'], müssen: ['müsst'], wollen: ['wollt'],
  möchten: ['möchtet'], dürfen: ['dürft'], sollen: ['sollt'], werden: ['werdet'], wissen: ['wisst'], mögen: ['mögt'],
}

/** Every form of a known verb → its infinitive, persons and tense slot (index in the list). */
const VERB_FORMS = new Map<string, { verb: string; persons: Set<Person>; slot: number }[]>()
for (const [verb, persons] of Object.entries(VERBS)) {
  const add = (form: string, person: Person | undefined, slot: number) => {
    const list = VERB_FORMS.get(form) ?? []
    let entry = list.find((e) => e.verb === verb && e.slot === slot)
    if (!entry) list.push((entry = { verb, persons: new Set(), slot }))
    if (person) entry.persons.add(person)
    VERB_FORMS.set(form, list)
  }
  for (const [person, forms] of Object.entries(persons) as [Person, readonly string[]][]) {
    forms.forEach((form, slot) => add(form, person, slot))
  }
  for (const form of OTHER_FORMS[verb] ?? []) add(form, undefined, -1)
}

// ---------------------------------------------------------------------------------------
// Checking

interface Token {
  text: string
  start: number
  end: number
  /** Whether a punctuation mark separates this token from the previous one. */
  breakBefore: boolean
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  const re = /[A-Za-zÄÖÜäöüß]+(?:-[A-Za-zÄÖÜäöüß]+)*|[^\sA-Za-zÄÖÜäöüß]+/g
  let breakNext = true
  for (const m of text.matchAll(re)) {
    if (!/[A-Za-zÄÖÜäöüß]/.test(m[0])) {
      // Punctuation (and digits) break phrases.
      breakNext = true
      continue
    }
    tokens.push({ text: m[0], start: m.index, end: m.index + m[0].length, breakBefore: breakNext })
    breakNext = false
  }
  return tokens
}

/** Keeps the capital of the original word, e.g. at the start of a sentence. */
const matchCase = (original: string, replacement: string): string =>
  /^[A-ZÄÖÜ]/.test(original) ? replacement[0].toUpperCase() + replacement.slice(1) : replacement

const capitalise = (word: string) => word[0].toUpperCase() + word.slice(1)
const list = (items: readonly string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} or ${items.at(-1)}` : items[0])
const quote = (s: string) => `‘${s}’`

/** A correction to one stretch of the text a pass was given. */
type Edit = Pick<GrammarIssue, 'start' | 'end' | 'correction' | 'explanation'>

/** Where a position in the text after `edits` was before them; inside an edit, its `edge`. */
function mapBack(edits: readonly Edit[], position: number, edge: 'start' | 'end'): number {
  let shift = 0
  for (const e of edits) {
    const from = e.start + shift
    const to = from + e.correction.length
    if (position < from || (position === from && edge === 'start')) break
    if (position < to) return e[edge]
    shift += e.correction.length - (e.end - e.start)
  }
  return position - shift
}

/** Verbs that say where something is, so a two-way preposition with them takes the dative. */
const LOCATED = /^(?:finde|findet|finden|steht?|stehe|stehen|ist|sind)$/
/** Dative verbs, whose object is never `mich` or `dich`. */
const DATIVE_VERBS = new Set(['passt', 'passen', 'gefällt', 'gefallen', 'gehört', 'gehören', 'hilft', 'schmeckt', 'fehlt'])
const HELP_REQUEST = new Set(['können', 'könnten', 'kannst', 'könntest', 'würden'])
/** Places that need their article after in, an, auf or aus (`in der Kantine`, not `in Kantine`). */
const PLACES = new Set(['Kantine', 'Bühne', 'Probebühne', 'Garderobe', 'Büro', 'Theater', 'Pforte', 'Dispo'])
const ON_SCHEDULE = new Set(['Dispo', 'Tagesplan', 'Spielplan', 'Probenplan'])
const STAGES = /bühne$/i

/** Set phrases and prepositions that the noun-phrase rules can't judge from the forms alone. */
function checkFixedPhrase(tokens: Token[], i: number, lexicon: Map<string, NounEntry>, covered: Set<number>, text: string): Edit | undefined {
  const at = (k: number) => (tokens[k] && !tokens[k].breakBefore ? tokens[k] : undefined)
  const lower = (k: number) => at(k)?.text.toLowerCase() ?? ''
  const first = tokens[i]
  const word = first.text.toLowerCase()
  let from = i
  while (from > 0 && !tokens[from].breakBefore) from--
  let to = i
  while (at(to + 1)) to++
  const clause = tokens.slice(from, to + 1).map((t) => t.text.toLowerCase())
  const edit = (last: number, correction: string, explanation: string): Edit => {
    for (let k = i; k <= last; k++) covered.add(k)
    return { start: first.start, end: tokens[last].end, correction, explanation }
  }

  // "es passt mich", "Können Sie mich helfen"
  if (word === 'mich' || word === 'dich') {
    const before = tokens[i - 1]
    const adjacent = before && !first.breakBefore && DATIVE_VERBS.has(before.text.toLowerCase()) ? before.text.toLowerCase() : undefined
    const verb = adjacent ?? (clause.at(-1) === 'helfen' && HELP_REQUEST.has(clause[0]) ? 'helfen' : undefined)
    if (!verb) return undefined
    const dative = word === 'mich' ? 'mir' : 'dir'
    return edit(i, matchCase(first.text, dative), `${quote(verb)} takes the dative: ${quote(dative)}, not ${quote(word)}.`)
  }

  const cases = PREPOSITION_CASES[word]
  if (!cases) return undefined
  const article = lower(i + 1)
  const isArticle = Object.values(DEF_FORMS).some((forms) => forms.includes(article))

  // "an der welchen Bühne": welch- replaces the article.
  if (isArticle && /^welche[nmrs]?$/.test(lower(i + 2))) {
    const noun = at(i + 3) && lookupNoun(lexicon, tokens[i + 3].text)
    if (!noun) return undefined
    const prep = word === 'an' && (STAGES.test(noun.lemma) || noun.lemma === 'Seite') ? 'auf' : word
    const welch = determinerForm({ kind: 'der-word', stem: 'welch', readings: [] }, noun.gender, cases[0])
    return edit(
      i + 3,
      `${matchCase(first.text, prep)} ${welch} ${capitalise(tokens[i + 3].text)}`,
      `${quote('Welch-')} takes the place of the article, so there is no ${quote(article)} before it.${prep === word ? '' : ` For ${GENDER_ARTICLES[noun.gender]} ${noun.lemma}, the preposition is ${quote(prep)}.`}`,
    )
  }

  // "ab Auftakt": in a sentence, the upbeat needs its article. On its own it is a usual call.
  if (word === 'ab' && article === 'auftakt' && clause.some((w) => PRONOUN_PERSONS[w] || w === 'sie')) {
    return edit(i + 1, `${first.text} dem Auftakt`, 'In a full sentence, Auftakt needs its article: ab dem Auftakt. Short calls in rehearsal often leave it out.')
  }

  // "in Kantine": a place needs its article, unless a number names it ("auf Bühne 2").
  const next = at(i + 1)
  if (['in', 'an', 'auf', 'aus'].includes(word) && next && PLACES.has(next.text)) {
    if (/^\s*(?:\d|eins|zwei|drei|vier|[A-Z]\b)/.test(text.slice(next.end))) return undefined
    const { gender } = lookupNoun(lexicon, next.text) ?? {}
    if (!gender) return undefined
    const dative = determinerForm({ kind: 'def', stem: '', readings: [] }, gender, 'dat')
    const head = contract(word, dative) ?? `${word} ${dative}`
    const goal = determinerForm({ kind: 'def', stem: '', readings: [] }, gender, 'acc')
    const goalHead = contract(word, goal) ?? `${word} ${goal}`
    const moving = cases.length === 2 && clause.some((w) => /^(?:gehe|gehen|geht|gehst|komme|kommen|kommt|bringe|bringen|gegangen)$/.test(w))
    return edit(
      i + 1,
      `${matchCase(first.text, moving ? goalHead : head)} ${next.text}`,
      `${quote(next.text)} needs its article here${cases.length === 2 ? `: ${head} ${next.text} for where something is, ${goalHead} ${next.text} for where it goes` : ''}.`,
    )
  }

  // "an die Dispo", "an der Bühne ist die Probe": both take auf.
  const det = next && parseDeterminer(next.text)
  const nounToken = at(i + 2)
  const noun = nounToken && lookupNoun(lexicon, nounToken.text)
  if (word === 'an' && det && noun && nounToken) {
    const onStage = STAGES.test(noun.lemma) && clause.some((w) => /^(?:probe|vorstellung|singe|singen|proben|auftreten|ist)$/.test(w))
    if (!onStage && !(ON_SCHEDULE.has(noun.lemma) && !clause.some((w) => /^h[aä]lt/.test(w)))) return undefined
    const located = clause.some((w) => LOCATED.test(w))
    const c: Case = located || !det.readings.some((r) => r.g === noun.gender && r.c === 'acc') ? 'dat' : 'acc'
    return edit(
      i + 2,
      `${matchCase(first.text, 'auf')} ${determinerForm(det, noun.gender, c)} ${capitalise(nounToken.text)}`,
      `Use ${quote('auf')} with ${GENDER_ARTICLES[noun.gender]} ${noun.lemma}${located ? ', and the dative for where something is' : ''}.`,
    )
  }
  return undefined
}

/** Builds a checker; the built-in noun list is extended with `vocab`'s nouns. */
export function createGrammarChecker(opts: GrammarCheckerOptions = {}): GrammarChecker {
  const lexicon = buildLexicon(opts)
  const checkSpelling = opts.texts
    ? createSpellingChecker(opts.texts, [
        ...Object.values(BUILT_IN_NOUNS), ...Object.values(WEAK_NOUNS), ...VERB_FORMS.keys(), ...KNOWN_VERBS, ...(opts.vocab ?? []).map((v) => v.de),
      ])
    : () => []
  const checkPhrases = (text: string): Edit[] => {
    const tokens = tokenize(text)
    const issues: Edit[] = []
    const covered = new Set<number>()
    for (let i = 0; i < tokens.length; i++) {
      if (covered.has(i)) continue
      const issue = checkFixedPhrase(tokens, i, lexicon, covered, text) ?? checkNounPhrase(tokens, i, lexicon, covered) ?? checkVerb(tokens, i, covered)
      if (issue) issues.push(issue)
    }
    return issues
  }
  // Each pass checks the text as the one before corrected it, so a misspelt noun still gets its
  // article checked and word order is suggested with the right forms.
  return (text) => {
    const issues: GrammarIssue[] = []
    const passes: Edit[][] = []
    let corrected = text
    for (const pass of [checkSpelling, checkPhrases, checkWordOrder]) {
      const edits = pass(corrected).sort((a, b) => a.start - b.start)
      const inOriginal = (at: number, edge: 'start' | 'end') => passes.reduceRight((pos, done) => mapBack(done, pos, edge), at)
      for (const { start, end, correction, explanation } of edits) {
        issues.push({ original: corrected.slice(start, end), correction, explanation, start: inOriginal(start, 'start'), end: inOriginal(end, 'end') })
      }
      for (const { start, end, correction } of [...edits].reverse()) {
        corrected = corrected.slice(0, start) + correction + corrected.slice(end)
      }
      passes.push(edits)
    }
    return { issues: issues.sort((a, b) => a.start - b.start), corrected }
  }
}

/**
 * Checks a noun phrase starting at `tokens[i]`: a determiner (or a contracted preposition),
 * optional adjectives, then a known noun. Returns at most one issue for the phrase.
 */
function checkNounPhrase(tokens: Token[], i: number, lexicon: Map<string, NounEntry>, covered: Set<number>): Edit | undefined {
  const first = tokens[i]
  const lower = first.text.toLowerCase()
  const contraction = CONTRACTIONS[lower]
  let det: Determiner | undefined
  let prep: string | undefined
  const detIndex = i
  if (contraction) {
    prep = contraction.prep
    det = parseDeterminer(contraction.article)
  } else {
    det = parseDeterminer(first.text)
    if (!det) return undefined
    const before = tokens[i - 1]
    if (before && !first.breakBefore && PREPOSITION_CASES[before.text.toLowerCase()]) prep = before.text.toLowerCase()
  }
  if (!det) return undefined
  // "ihr einen Monitor": before another article, ihr is a pronoun.
  if (det.kind === 'ein' && tokens[i + 1] && !tokens[i + 1].breakBefore && parseDeterminer(tokens[i + 1].text)) return undefined
  // "Ist das Takt 109?", "Das sind …": after a form of sein, "das" is "that", not an article.
  const previous = tokens[i - 1]
  if (!contraction && lower === 'das' && previous && !first.breakBefore && SEIN_FORMS.has(previous.text.toLowerCase())) return undefined

  // Adjectives (and adverbs before them), then the noun.
  const adjectives: number[] = []
  let j = detIndex + 1
  while (j < tokens.length && !tokens[j].breakBefore && j - detIndex <= 4) {
    const word = tokens[j].text
    if (ADVERBS.has(word) && adjectives.length === 0) {
      j++
      continue
    }
    if (splitAdjective(word) || INVARIANT_ADJECTIVES.has(word)) {
      adjectives.push(j)
      j++
      continue
    }
    break
  }
  const nounToken = tokens[j]
  if (!nounToken || nounToken.breakBefore) return undefined
  const noun = lookupNoun(lexicon, nounToken.text)
  if (!noun) return undefined
  // A lower-case word that is also a common verb, adverb or adjective ("das essen", "der morgen").
  if (!/^[A-ZÄÖÜ]/.test(nounToken.text) && LOWER_CASE_HOMOGRAPHS.has(nounToken.text)) return undefined
  // "um ein Uhr" is how the time is said.
  if (noun.lemma === 'Uhr' && det.kind === 'ein' && det.stem === 'ein') return undefined

  const cases = prep ? PREPOSITION_CASES[prep] : CASES
  const nounSlots: (Gender | 'pl')[] = noun.weakOblique ? ['m', 'pl'] : noun.maybePlural ? [noun.gender, 'pl'] : [noun.gender]
  const fits = (r: Reading) => {
    if (!nounSlots.includes(r.g) || !cases.includes(r.c)) return false
    // A weak noun: the base form only in the nominative singular, the -n form everywhere else.
    if (noun.weak && r.g === 'm') return noun.weakOblique ? r.c !== 'nom' : r.c === 'nom'
    return true
  }
  const valid = det.readings.filter(fits)

  for (let k = detIndex; k <= j; k++) covered.add(k)
  const phraseStart = prep && !contraction ? tokens[i - 1].start : first.start

  const adjOk = (r: Reading) => adjectives.every((a) => {
    const split = splitAdjective(tokens[a].text)
    return !split || split.ending === adjectiveEnding(det!.kind, r.g, r.c)
  })
  const capitalIssue = !/^[A-ZÄÖÜ]/.test(nounToken.text)

  if (valid.length > 0 && (adjectives.length === 0 || valid.some(adjOk)) && !capitalIssue) return undefined

  // The reading to suggest: the noun's gender, and the case the determiner (or preposition) implies.
  let target: Reading
  if (valid.length > 0) {
    target = valid.find(adjOk) ?? valid[0]
  } else {
    const detCases = det.readings.map((r) => r.c)
    const c = cases.find((x) => detCases.includes(x)) ?? cases[0]
    target = { g: noun.gender, c }
  }

  const nounForm = noun.weak && target.g === 'm' ? (target.c === 'nom' ? noun.lemma : WEAK_NOUNS[noun.lemma]) : capitalise(nounToken.text)
  const adjForms = adjectives.map((a) => {
    const split = splitAdjective(tokens[a].text)
    return split ? split.stem + adjectiveEnding(det!.kind, target.g, target.c) : tokens[a].text
  })
  const detForm = determinerForm(det, target.g, target.c)
  const middle = tokens.slice(detIndex + 1, j).map((t, k) => {
    const idx = adjectives.indexOf(detIndex + 1 + k)
    return idx >= 0 ? adjForms[idx] : t.text
  })

  let head: string
  if (contraction) {
    head = matchCase(first.text, contract(contraction.prep, detForm) ?? `${contraction.prep} ${detForm}`)
  } else {
    const prepText = prep ? tokens[i - 1].text : undefined
    // A corrected definite article after a preposition takes the usual contraction ("im Büro").
    const contracted = prep && det.kind === 'def' ? contract(prep, detForm) : undefined
    head = prepText ? (contracted ? matchCase(prepText, contracted) : `${prepText} ${matchCase(first.text, detForm)}`) : matchCase(first.text, detForm)
  }
  const correction = [head, ...middle, nounForm].join(' ')
  const originalText = tokensText(tokens, prep && !contraction ? i - 1 : detIndex, j)
  if (correction === originalText) return undefined

  const explanation = explain({ det, valid, noun, prep, target, detText: first.text, adjectivesWrong: valid.length > 0 && !valid.some(adjOk), capitalIssue, nounToken, cases, weakWrong: valid.length === 0 && det.readings.some((r) => nounSlots.includes(r.g) && cases.includes(r.c)) })
  return { correction, explanation, start: phraseStart, end: nounToken.end }
}

function tokensText(tokens: Token[], from: number, to: number): string {
  return tokens.slice(from, to + 1).map((t) => t.text).join(' ')
}

function explain(x: {
  det: Determiner
  valid: Reading[]
  noun: NounEntry
  prep: string | undefined
  target: Reading
  detText: string
  adjectivesWrong: boolean
  capitalIssue: boolean
  nounToken: Token
  cases: readonly Case[]
  weakWrong: boolean
}): string {
  const { noun, prep, target } = x
  const parts: string[] = []
  const gender = `${quote(noun.lemma)} is ${GENDER_NAMES[noun.gender]} (${GENDER_ARTICLES[noun.gender]} ${noun.lemma})`
  const prepCase = prep ? `${quote(prep)} takes the ${list(x.cases.map((c) => CASE_NAMES[c]))}` : undefined
  if (x.valid.length === 0) {
    const genderFits = x.det.readings.some((r) => r.g === noun.gender || (noun.maybePlural && r.g === 'pl'))
    const caseFits = x.det.readings.some((r) => x.cases.includes(r.c))
    if (x.weakWrong) {
      parts.push(`${quote(noun.lemma)} is a weak noun: it takes -n or -en in every case except the nominative singular (${GENDER_ARTICLES[noun.gender]} ${noun.lemma}, ${prep ? 'the' : 'e.g.'} ${CASE_NAMES[target.c]} ${WEAK_NOUNS[noun.lemma]})`)
    } else if (!genderFits) {
      parts.push(prepCase ? `${gender}, and ${prepCase}` : gender)
      if (!prep) parts.push(`${quote(x.detText)} doesn't go with a ${GENDER_NAMES[noun.gender]} noun`)
    } else if (!caseFits && prepCase) {
      parts.push(`${prepCase}, and ${gender.replace(/^‘[^’]+’ is /, `${quote(noun.lemma)} is `)}`)
    } else {
      parts.push(prepCase ? `${gender}, and ${prepCase}` : gender)
    }
    if (!x.weakWrong && noun.weak && target.c !== 'nom') parts.push(`It is also a weak noun: ${WEAK_NOUNS[noun.lemma]} outside the nominative`)
    if (x.cases.length === 2 && x.cases[0] === 'dat' && x.cases[1] === 'acc') {
      parts.push(`Use the dative for where something is, and the accusative (${determinerFormForExplain(x.det, noun.gender, 'acc', prep)} ${noun.lemma}) for where it goes`)
    }
  } else if (x.adjectivesWrong) {
    const kind = x.det.kind === 'ein' ? 'after ein, kein or a possessive' : 'after der, die, das or dieser'
    parts.push(`The adjective ending ${kind} depends on gender and case: here ${GENDER_NAMES[noun.gender]} ${CASE_NAMES[target.c]}, so -${adjectiveEnding(x.det.kind, target.g, target.c)}`)
  }
  if (x.capitalIssue) parts.push(`German nouns start with a capital letter: ${capitalise(x.nounToken.text)}`)
  const sentence = parts.join('. ')
  return sentence.endsWith('.') ? sentence : `${sentence}.`
}

/** "die Garderobe" / "ins Foto"-style phrase for the accusative alternative of a two-way preposition. */
function determinerFormForExplain(det: Determiner, g: Gender, c: Case, prep: string | undefined): string {
  const form = determinerForm(det, g, c)
  if (!prep) return form
  return contract(prep, form) ?? `${prep} ${form}`
}

/**
 * Checks a pronoun (`ich`, `du`, `er`, `wir`) against the verb right after it, or, if there
 * is none, the verb right before it (`Kann ich …`).
 */
function checkVerb(tokens: Token[], i: number, covered: Set<number>): Edit | undefined {
  const pronoun = tokens[i]
  const person = PRONOUN_PERSONS[pronoun.text.toLowerCase()]
  if (!person) return undefined
  const after = tokens[i + 1] && !tokens[i + 1].breakBefore ? tokens[i + 1] : undefined
  const before = tokens[i - 1] && !pronoun.breakBefore ? tokens[i - 1] : undefined
  const verbToken = after && VERB_FORMS.has(after.text.toLowerCase()) ? after : before && VERB_FORMS.has(before.text.toLowerCase()) ? before : undefined
  if (!verbToken) return undefined
  const entries = VERB_FORMS.get(verbToken.text.toLowerCase())!
  if (entries.some((e) => e.persons.has(person))) return undefined
  // Suggest the same verb, in the same tense, for this person.
  const entry = entries.find((e) => e.slot >= 0) ?? entries[0]
  const forms = VERBS[entry.verb][person] ?? []
  const form = forms[Math.max(0, entry.slot)] ?? forms[0]
  if (!form) return undefined
  const verbFirst = verbToken === before
  const fixedVerb = matchCase(verbToken.text, form)
  covered.add(i)
  covered.add(tokens.indexOf(verbToken))
  const correction = verbFirst ? `${fixedVerb} ${pronoun.text}` : `${pronoun.text} ${fixedVerb}`
  return {
    correction,
    explanation: `With ${quote(pronoun.text.toLowerCase())}, ${quote(entry.verb)} is ${quote(form)}.`,
    start: verbFirst ? verbToken.start : pronoun.start,
    end: verbFirst ? pronoun.end : verbToken.end,
  }
}
