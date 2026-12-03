/**
 * The rehearsal lines Souffleur asks: German sentences from the grammar patterns the learner
 * has already been taught, each with one word gapped and four forms to choose from. The gap is
 * the word that carries the pattern: the verb of a Sie-imperative, the ending of a polite
 * Könnten/Würden/Hätte, the article after a preposition (or a contraction such as `zur`), or, as
 * a last resort, the ending of a verb after `ich`.
 * The other three options are other forms of the same word, so only grammar tells them apart.
 */
import type { ContentBundle, GrammarPattern } from '../../content/schema'
import type { Progress } from '../../learner/repository'

/** Options shown for each gap: the answer and three other forms. */
export const OPTION_COUNT = 4
/** Lines in a round (fewer when the taught patterns have fewer). */
export const LINES_PER_ROUND = 8

/** A gapped line: `before`, the gap, `after`, with the answer and its decoys as `options`. */
export interface GappedLine {
  /** The whole German sentence, as authored. */
  de: string
  /** What the line means or is for, in English: the example's translation or the variation's task. */
  cue: string
  /** The pattern the line comes from. */
  patternId: string
  before: string
  answer: string
  after: string
  /** The answer and three other forms, in the order shown. */
  options: string[]
}

type Gap = { index: number; family: string[] }
type Rule = (words: readonly string[]) => Gap | null

const PREPOSITIONS = new Set([
  'aus', 'bei', 'mit', 'nach', 'seit', 'von', 'zu', 'gegenüber',
  'an', 'auf', 'hinter', 'in', 'neben', 'über', 'unter', 'vor', 'zwischen',
  'durch', 'für', 'gegen', 'ohne', 'um',
])
const DEFINITE = ['der', 'die', 'das', 'den', 'dem']
const INDEFINITE = ['ein', 'eine', 'einen', 'einem', 'einer']
/**
 * Dative contractions and wrong-case or wrong-gender alternatives to them. The uncontracted
 * dative (`zu der`, `von dem`, `bei dem`) is left out because it is also correct.
 */
const CONTRACTIONS: Record<string, string[]> = {
  zum: ['zum', 'zur', 'zu den', 'zu die', 'zu das'],
  zur: ['zur', 'zum', 'zu den', 'zu die', 'zu das'],
  vom: ['vom', 'von der', 'von den', 'von die', 'von das'],
  beim: ['beim', 'bei der', 'bei den', 'bei die', 'bei das'],
}
/** Konjunktiv II stems used in polite requests, whose endings change with the subject. */
const POLITE_STEM = /^(könnt|würd|dürft|hätt|möcht)(e|en)$/i
const IRREGULAR_PRESENT: Record<string, string[]> = {
  habe: ['habe', 'hast', 'hat', 'haben'],
  bin: ['bin', 'bist', 'ist', 'sind'],
}

const lower = (s: string) => s.toLocaleLowerCase('de')
const withCase = (form: string, like: string) =>
  like[0] === like[0].toLocaleUpperCase('de') ? form[0].toLocaleUpperCase('de') + form.slice(1) : form
/** Stems ending in t or d take -est/-et (`wartest`, `wartet`). */
const takesE = (stem: string) => /[td]$/.test(stem)
/** The du-form ending used as a decoy: `-est` after t, d, s, z, ß or x (`wartest`, `sitzest`), else `-st`. */
const duEnding = (stem: string) => (/[tdszßx]$/.test(stem) ? 'est' : 'st')

/**
 * Before a noun ending in -n (`Dirigenten`, `Kollegen`) a dative plural may also be correct:
 * `mit den Dirigenten` as well as `mit dem Dirigenten`, `zu den Dirigenten` as well as `zum`.
 * So the singular `dem` and the plural `den` are never decoys for each other there.
 */
const dropPluralTwin = (family: string[], answer: string, next = '') => {
  if (!/n$/i.test(next)) return family
  const twin: Record<string, string> = { dem: 'den', den: 'dem' }
  return family.filter((f) => f !== twin[answer] && !/ den$/.test(f))
}

/** The article after a preposition (`mit dem`, `auf die`): its case ending. */
const article: Rule = (words) => {
  for (let i = 1; i < words.length; i++) {
    if (!PREPOSITIONS.has(lower(words[i - 1]))) continue
    const w = lower(words[i])
    const family = DEFINITE.includes(w) ? DEFINITE : INDEFINITE.includes(w) ? INDEFINITE : null
    if (family) return { index: i, family: dropPluralTwin(family, w, words[i + 1]) }
  }
  return null
}

/** A dative contraction (`zur Kantine`, `vom Pförtner`): the case and gender it carries. */
const contraction: Rule = (words) => {
  for (let i = 0; i < words.length; i++) {
    const w = lower(words[i])
    if (CONTRACTIONS[w]) return { index: i, family: dropPluralTwin(CONTRACTIONS[w], w, words[i + 1]) }
  }
  return null
}

/** A polite Konjunktiv II verb (`Könnten Sie`, `Ich hätte`): its ending. */
const polite: Rule = (words) => {
  for (let i = 0; i < words.length; i++) {
    const m = POLITE_STEM.exec(words[i])
    if (m) return { index: i, family: ['e', 'est', 'en', 'et'].map((end) => m[1] + end) }
  }
  return null
}

/** The verb of a Sie-imperative (`Warten Sie …`, `Bitte warten Sie …`): the Sie-form. */
const sieImperative: Rule = (words) => {
  const i = lower(words[0]) === 'bitte' ? 1 : 0
  const verb = words[i]
  if (!verb || words[i + 1] !== 'Sie') return null
  if (lower(verb) === 'seien') return { index: i, family: ['seien', 'seid', 'sei', 'sind'] }
  if (!/[^e]en$/i.test(verb)) return null
  const stem = verb.slice(0, -2)
  return { index: i, family: [verb, stem + (takesE(stem) ? 'et' : 't'), stem, stem + 'e'] }
}

/** The verb next to `ich` (`Ich gehe`, `komme ich`): its ending. */
const ichPresent: Rule = (words) => {
  for (let i = 0; i < words.length; i++) {
    const nextToIch = lower(words[i - 1] ?? '') === 'ich' || lower(words[i + 1] ?? '') === 'ich'
    const w = lower(words[i])
    if (!nextToIch || w === 'ich') continue
    if (IRREGULAR_PRESENT[w]) return { index: i, family: IRREGULAR_PRESENT[w] }
    if (!/[^e]e$/.test(w) || i === 0) continue
    const stem = w.slice(0, -1)
    return { index: i, family: [w, stem + duEnding(stem), stem + (takesE(stem) ? 'et' : 't'), stem + 'en'] }
  }
  return null
}

const DEFAULT_RULES: readonly Rule[] = [article, contraction, polite, sieImperative, ichPresent]
/** Patterns whose own form should be gapped first, ahead of the default order. */
const PATTERN_RULES: Record<string, readonly Rule[]> = {
  'grammar.sie-imperativ': [sieImperative, polite, article, contraction, ichPresent],
  'grammar.hoefliche-bitten': [polite, sieImperative, article, contraction, ichPresent],
}

/** Splits a word from punctuation stuck to it (`Moment!` → `Moment`, `!`). */
const splitWord = (token: string) => {
  const m = /^(.*?)([.,!?;:…]*)$/u.exec(token)!
  return { core: m[1], punct: m[2] }
}

/**
 * Gaps one word of `de`, or returns null when no rule finds a word with four distinct forms.
 * The options are shuffled with `random`.
 */
export function gapLine(
  de: string,
  { cue = '', patternId = '', random = Math.random }: { cue?: string; patternId?: string; random?: () => number } = {},
): GappedLine | null {
  const tokens = de.trim().split(/\s+/)
  const words = tokens.map((t) => splitWord(t).core)
  for (const rule of PATTERN_RULES[patternId] ?? DEFAULT_RULES) {
    const gap = rule(words)
    if (!gap) continue
    const answer = words[gap.index]
    const others = [...new Set(gap.family.map((f) => withCase(lower(f), answer)))].filter((f) => f !== answer)
    if (others.length < OPTION_COUNT - 1) continue
    const options = shuffle([answer, ...shuffle(others, random).slice(0, OPTION_COUNT - 1)], random)
    return {
      de,
      cue,
      patternId,
      before: tokens.slice(0, gap.index).join(' '),
      answer,
      after: splitWord(tokens[gap.index]).punct + (gap.index + 1 < tokens.length ? ' ' + tokens.slice(gap.index + 1).join(' ') : ''),
      options,
    }
  }
  return null
}

/** A variation's task without its trailing word hints: `Ask … (warten, einen Moment)` → `Ask …`. */
const taskOnly = (prompt: string) => prompt.replace(/\s*\([^)]*\)\s*$/, '').trim()

/** Every line a pattern can give: its examples, then its variations' first answers, each once. */
export function patternLines(pattern: GrammarPattern, random: () => number = Math.random): GappedLine[] {
  const sources = [
    ...pattern.examples.map((e) => ({ de: e.de, cue: e.en })),
    ...pattern.variations.map((v) => ({ de: v.answers[0], cue: taskOnly(v.prompt) })),
  ]
  const seen = new Set<string>()
  const lines: GappedLine[] = []
  for (const { de, cue } of sources) {
    if (seen.has(de)) continue
    seen.add(de)
    const line = gapLine(de, { cue, patternId: pattern.id, random })
    if (line) lines.push(line)
  }
  return lines
}

/**
 * The grammar patterns the learner has been taught: those of every grammar lesson they have
 * completed, in course order.
 */
export function taughtPatternIds(
  content: Pick<ContentBundle, 'tracks' | 'lessons'>,
  progress: readonly Pick<Progress, 'id' | 'status'>[],
): string[] {
  const done = new Set(progress.filter((p) => p.status === 'completed').map((p) => p.id))
  const lessons = new Map(content.lessons.map((l) => [l.id, l]))
  const ids: string[] = []
  for (const track of content.tracks) {
    for (const lessonId of track.lessonIds) {
      const lesson = lessons.get(lessonId)
      if (lesson?.type !== 'grammar' || !done.has(lesson.id)) continue
      for (const id of lesson.itemIds) if (!ids.includes(id)) ids.push(id)
    }
  }
  return ids
}

/** The lines for a round: from the taught patterns, shuffled, at most `count`. */
export function planRound(
  content: Pick<ContentBundle, 'tracks' | 'lessons' | 'grammar'>,
  progress: readonly Pick<Progress, 'id' | 'status'>[],
  random: () => number,
  count = LINES_PER_ROUND,
): GappedLine[] {
  const patterns = new Map(content.grammar.map((g) => [g.id, g]))
  const pool = taughtPatternIds(content, progress).flatMap((id) => {
    const pattern = patterns.get(id)
    return pattern ? patternLines(pattern, random) : []
  })
  return shuffle(pool, random).slice(0, count)
}

/** A shuffled copy (Fisher–Yates). */
function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
