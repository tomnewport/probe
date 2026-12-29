/**
 * Word-order checks for the learner's German replies (#279). Like the rest of the grammar check
 * they look only for patterns that are clearly wrong, and say nothing when unsure:
 *
 * - a modal's infinitive, or a perfect tense's participle, left before the rest of the sentence
 *   (`Ich möchte sprechen mit Frau Schneider`),
 * - the verb after the subject when something else comes first (`Morgen ich habe Probe`),
 *   including questions (`Wo ich kann mich einsingen?`),
 * - the verb straight after the subject in a weil/dass/wenn/ob clause (`weil ich bin krank`).
 */

export interface OrderIssue {
  start: number
  end: number
  correction: string
  explanation: string
}

const words = (list: string) => new Set(list.trim().split(/\s+/))

const MODALS = words(`möchte möchtest möchten kann kannst können könnte könntest könnten muss musst müssen müsste müssten
  will willst wollen wollte wollten soll sollst sollen sollte sollten darf darfst dürfen dürfte dürften würde würdest würden`)
const PERFECT = words('habe hast hat haben hatte hatten bin bist ist sind war waren')
const INFINITIVES = words(`sprechen gehen kommen sehen haben sein fragen wissen treffen finden anmelden singen proben beginnen
  anfangen holen abholen bringen mitbringen nehmen machen essen trinken lernen üben warten bleiben melden bekommen kaufen
  telefonieren reden absagen bestätigen vorsingen einsingen anrufen zurückrufen helfen zeigen geben sagen wiederholen
  hören verstehen stehen sitzen fahren zahlen bezahlen bestellen umziehen anziehen ausziehen unterschreiben suchen
  brauchen öffnen schließen schicken schreiben lesen spielen arbeiten wohnen mitkommen verschieben ändern`)
const PARTICIPLES = words(`vergessen verloren verpasst gesehen gehabt gemacht gesprochen gesungen angerufen bekommen gefunden
  gewartet verstanden mitgebracht gelernt geübt gekommen gegangen unterschrieben gegessen getrunken gekauft gebucht
  gebracht genommen gefragt bestellt bezahlt abgeholt studiert gearbeitet`)
/** `ich` forms of regular verbs and of the irregular ones whose `ich` form is regular. */
const ICH_FORMS = words(`habe bin kann muss will möchte soll darf werde würde hatte war könnte müsste sollte komme gehe brauche
  suche singe spreche sehe finde warte mache fange beginne nehme fahre verstehe weiß stehe höre hole bringe gebe rufe
  melde bleibe heiße wohne zahle bekomme kenne arbeite probe lerne übe esse trinke frage hoffe denke glaube sage`)
const PLURAL_FORMS = words(`haben sind können müssen wollen möchten sollen dürfen werden würden hatten waren könnten müssten
  sollten kommen gehen brauchen suchen singen sprechen sehen finden warten machen fangen beginnen nehmen fahren
  verstehen wissen stehen hören proben bleiben bekommen treffen fragen`)
const ER_FORMS = words('hat ist kann muss will möchte soll darf wird würde hatte war könnte müsste sollte kommt geht')
const DU_FORMS = words('hast bist kannst musst willst möchtest sollst darfst wirst würdest hattest warst könntest kommst gehst')

/** Every verb form the checks know, for the spelling check's word list. */
export const KNOWN_VERBS = [MODALS, PERFECT, INFINITIVES, PARTICIPLES, ICH_FORMS, PLURAL_FORMS, ER_FORMS, DU_FORMS].flatMap((forms) => [...forms])

const CONJUNCTIONS = words('und oder aber denn sondern')
const SUBORDINATORS = words('weil dass wenn ob obwohl damit falls')
const QUESTION_WORDS = words('wo wann wie was wer wen wem warum wieso woher wohin welche welcher welches welchen welchem')
/** Words that make a statement's verb come next when they stand first. */
const OPENERS = words('heute morgen gestern jetzt dann danach leider hier später nachher vorher vielleicht zuerst natürlich normalerweise')
const TIME_OF_DAY = words('abend morgen nachmittag mittag vormittag früh nacht')
const DETERMINERS = /^(?:der|die|das|den|dem|(?:ein|kein|mein|dein|ihr|unser|dies)(?:e|en|em|er|es)?)$/
/** Prepositions that open a phrase the verb needs; `in der Pause` and the like may trail in speech. */
const COMPLEMENTS = words('mit ins zu zum zur nach auf aufs von vom über')
const GOAL = words('die den das')
const TIMES = words('heute morgen jetzt später')
const PREPOSITIONS = words('mit für in im ins an am auf aus zu zum zur nach von vom über um vor hinter neben unter durch gegen wegen seit')
const TAIL_WORDS = words('mich dich ihn sie es uns mir dir ihm ihnen nicht hier dort')
/** Prefixes that rejoin their verb at the end of a subordinate clause (`rufe … an` → `anrufe`). */
const PREFIXES = words('an ab auf aus ein mit vor um weiter zurück los')

interface Word {
  text: string
  lower: string
  start: number
  end: number
}
interface Clause {
  words: Word[]
  /** The punctuation mark or conjunction before the clause; empty at the start of the text. */
  before: string
  /** The mark that ends its sentence, if any. */
  sentenceEnd: string
}

function clauses(text: string): Clause[] {
  const out: Clause[] = []
  let current: Clause = { words: [], before: '', sentenceEnd: '' }
  const close = (before: string) => {
    if (current.words.length) out.push(current)
    current = { words: [], before, sentenceEnd: '' }
  }
  for (const m of text.matchAll(/\d+(?:[.:]\d+)*|\p{L}+(?:[-'’]\p{L}+)*|[^\s\p{L}\d]/gu)) {
    const lower = m[0].toLowerCase()
    if (!/[\p{L}\d]/u.test(m[0]) || CONJUNCTIONS.has(lower)) close(m[0])
    else current.words.push({ text: m[0], lower, start: m.index, end: m.index + m[0].length })
  }
  close('')
  for (const clause of out) {
    clause.sentenceEnd = /[.!?]/.exec(text.slice(clause.words.at(-1)!.end))?.[0] ?? ''
  }
  return out
}

/** Whether `verb` is a form that goes with the subject pronoun (`Sie` counts only with its capital). */
function agrees(pronoun: Word | undefined, verb: Word | undefined): boolean {
  if (!pronoun || !verb) return false
  if (pronoun.lower === 'ich') return ICH_FORMS.has(verb.lower)
  if (pronoun.lower === 'du') return DU_FORMS.has(verb.lower)
  if (pronoun.lower === 'er') return ER_FORMS.has(verb.lower)
  if (pronoun.lower === 'wir' || pronoun.text === 'Sie') return PLURAL_FORMS.has(verb.lower)
  return false
}

const isFinite = (w: Word) => [ICH_FORMS, PLURAL_FORMS, ER_FORMS, DU_FORMS].some((forms) => forms.has(w.lower))
const join = (list: readonly Word[]) => list.map((w) => w.text).join(' ')

/** The pronoun and verb at `at` and `at + 1` swapped; the pronoun keeps its spelling. */
const swapped = (list: readonly Word[], at: number): Pick<OrderIssue, 'start' | 'end' | 'correction'> => ({
  start: list[0].start,
  end: list[at + 1].end,
  correction: join([...list.slice(0, at), list[at + 1], list[at]]),
})

/** `Ich möchte sprechen mit …`, `Ich habe vergessen meinen …`: the second verb goes last. */
function verbNotLast({ words: list }: Clause): OrderIssue | undefined {
  // In a weil/dass clause, or after "zu", other rules apply.
  if (SUBORDINATORS.has(list[0].lower) || list.some((w) => w.lower === 'zu' && INFINITIVES.has(list[list.indexOf(w) + 1]?.lower))) return undefined
  for (const [helpers, verbs, explanation] of [
    [MODALS, INFINITIVES, 'After möchte, kann, muss and the other modal verbs, the infinitive goes to the end.'],
    [PERFECT, PARTICIPLES, 'In the perfect tense, the participle goes to the end.'],
  ] as const) {
    const helper = list.findIndex((w) => helpers.has(w.lower))
    if (helper < 0) continue
    const at = list.findIndex((w, i) => i > helper && verbs.has(w.text))
    if (at < 0) continue
    // A closing "bitte" or "danke" stays where it is.
    let last = list.length - 1
    while (last > at && ['bitte', 'danke'].includes(list[last].lower)) last--
    const tail = list.slice(at + 1, last + 1)
    if (tail.length === 0) continue
    if (tail.some((w) => isFinite(w) || INFINITIVES.has(w.text) || PARTICIPLES.has(w.text) || QUESTION_WORDS.has(w.lower) || SUBORDINATORS.has(w.lower))) continue
    const [next] = tail
    // "Ich habe gehört das …" and the like are a missing comma or dass, not word order.
    const isObject = DETERMINERS.test(next.lower)
    const isGoal = next.lower === 'in' && GOAL.has(tail[1]?.lower)
    const isTime = TIMES.has(next.lower) && tail.length > 1
    if (!(isObject || isGoal || isTime || COMPLEMENTS.has(next.lower) || TAIL_WORDS.has(next.lower))) continue
    // "nicht" follows an object or a time, but comes before other phrases.
    const from = list[at - 1].lower === 'nicht' && (isObject || isTime) ? at - 1 : at
    return { start: list[from].start, end: list[last].end, correction: join([...tail, ...list.slice(from, at + 1)]), explanation }
  }
  return undefined
}

/** `Morgen ich habe Probe`, `Wo ich kann …?`, `Ich nicht verstehe`: the verb comes second. */
function verbNotSecond({ words: list, before, sentenceEnd }: Clause): OrderIssue | undefined {
  const [first] = list
  if (first.lower === 'ich' && list[1]?.lower === 'nicht' && agrees(first, list[2])) {
    return { ...swapped(list, 1), explanation: 'The verb comes second in a statement, and nicht follows it.' }
  }
  const at = list.findIndex((w, i) => i > 0 && agrees(w, list[i + 1]))
  if (at < 1 || at > 5 || list.slice(0, at).some(isFinite)) return undefined
  const lead = list.slice(0, at)

  if (lead.some((w) => QUESTION_WORDS.has(w.lower))) {
    // Only a direct question: "Ich weiß nicht, wo ich bin" and an echoed "Wo ich bin?" are fine.
    if (sentenceEnd !== '?' || before === ',' || at + 2 >= list.length) return undefined
    if (list.slice(at + 2).some((w) => agrees(list[at], w) && !INFINITIVES.has(w.lower))) return undefined
    return { ...swapped(list, at), explanation: 'In a question, the verb comes before the subject.' }
  }

  const opener = OPENERS.has(first.lower) && (at === 1 || (at === 2 && TIME_OF_DAY.has(list[1].lower)))
  // A phrase such as "Um zehn" or "Im Büro"; after a comma it could be a relative clause.
  const phrase = PREPOSITIONS.has(first.lower) && at > 1 && before !== ',' && !DETERMINERS.test(list[at - 1].lower)
  if (!opener && !phrase) return undefined
  // "Morgen ich bin …" may be a greeting without its comma.
  if (first.lower === 'morgen' && list[at + 1].lower === 'bin') return undefined
  return {
    ...swapped(list, at),
    explanation: `The verb comes second in a statement. When ‘${join(lead)}’ comes first, the subject follows the verb.`,
  }
}

/** `weil ich bin krank`: the verb goes last. */
function verbNotAtClauseEnd({ words: list }: Clause): OrderIssue | undefined {
  const [first, subject, verb, ...tail] = list
  if (!SUBORDINATORS.has(first.lower) || !agrees(subject, verb) || tail.length === 0) return undefined
  // Another finite verb means a missing comma, or a plural form that is really an infinitive.
  if (tail.some((w) => isFinite(w) && !INFINITIVES.has(w.lower)) || (tail.length > 1 && MODALS.has(tail.at(-1)!.lower))) return undefined
  const last = tail.at(-1)!
  const rest = PREFIXES.has(last.lower) ? [...tail.slice(0, -1).map((w) => w.text), last.text + verb.text] : [...tail.map((w) => w.text), verb.text]
  return {
    start: first.start,
    end: last.end,
    correction: [first.text, subject.text, ...rest].join(' '),
    explanation: `After ‘${first.lower}’, the verb goes to the end.`,
  }
}

/** At most one word-order issue per clause, in the order they appear. */
export function checkWordOrder(text: string): OrderIssue[] {
  return clauses(text).flatMap((clause) => verbNotAtClauseEnd(clause) ?? verbNotSecond(clause) ?? verbNotLast(clause) ?? [])
}
