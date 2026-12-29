import { z } from 'zod'
import { normaliseAnswer, prefixPairs } from '../learn/grading'

/**
 * Content schema shared by lessons, games and (later) the content API.
 *
 * A content bundle is one JSON document: a `version` plus one array per record
 * kind. Every record has an `id` that is unique across the whole bundle and must
 * never change or be reused once published, because learner state (reviews,
 * progress) refers to records by id.
 */

/** Stable record id: lowercase letters/digits in segments joined by `.`, `-` or `_`. */
export const Id = z
  .string()
  .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/, 'id must be lowercase a-z/0-9 segments joined by ".", "-" or "_"')

const Text = z.string().trim().min(1)
const Texts = z.array(Text).min(1)

export const CHOICE_DECOY_COUNT = 8

const TranslationAlternatives = z
  .strictObject({ en: Texts.optional(), de: Texts.optional() })
  .refine((a) => a.en !== undefined || a.de !== undefined, {
    message: 'alternatives must provide English or German answers',
  })

/** An audio file. `source` lets recordings replace generated speech one clip at a time. */
export const AudioClip = z.strictObject({
  id: Id,
  /** Path relative to the content root, e.g. `audio/ankommen/pfoertner-01.mp3`. */
  file: Text,
  source: z.enum(['tts', 'recorded', 'synthesized']),
  /** What is said, in German. For `tts` clips, the text the generator speaks. */
  transcript: Text.optional(),
  /**
   * Who speaks a `tts` clip (e.g. an authored spoken reward): a cast character id from
   * `docs/characters`. Picks that character's voice.
   */
  characterId: Id.optional(),
})

/** A character's pose in a scene: one of the pose images every cast sheet has (`docs/characters/<id>-<pose>.png`). */
export const ScenePose = z.enum(['neutral', 'action', 'reward'])

/** How many characters and lines a scene has. */
export const SCENE_CHARACTERS = { min: 1, max: 2 } as const
export const SCENE_LINES = { min: 1, max: 4 } as const

/**
 * A short scene in which cast characters speak, shown before the exercise it introduces (a
 * lesson, a grammar pattern or a conversation prompt). Each line is spoken by one of the scene's
 * characters, in their voice. Lines have no ids of their own: a line's generated clip is
 * `tts.<owner id>.scene.<line number>`.
 */
export const Scene = z
  .strictObject({
    characters: z
      .array(z.strictObject({ characterId: Id, pose: ScenePose }))
      .min(SCENE_CHARACTERS.min)
      .max(SCENE_CHARACTERS.max),
    lines: z
      .array(z.strictObject({ characterId: Id, de: Text, en: Text, audioId: Id.optional() }))
      .min(SCENE_LINES.min)
      .max(SCENE_LINES.max),
  })
  .superRefine((scene, ctx) => {
    const ids = scene.characters.map((c) => c.characterId)
    ids.forEach((id, i) => {
      if (ids.indexOf(id) !== i) ctx.addIssue({ code: 'custom', message: `"${id}" is in the scene twice`, path: ['characters', i, 'characterId'] })
    })
    scene.lines.forEach((line, i) => {
      if (!ids.includes(line.characterId)) {
        ctx.addIssue({ code: 'custom', message: `"${line.characterId}" speaks but is not one of the scene's characters`, path: ['lines', i, 'characterId'] })
      }
    })
  })

/** A vocabulary item or set phrase, practised as typed flashcards in both directions. */
export const VocabItem = z
  .strictObject({
    id: Id,
    de: Text,
    /**
     * What a voice should say when reading `de` as written sounds wrong, e.g. `Toitoitoi!` for
     * `Toi, toi, toi`, whose commas would be read as pauses. Never shown.
     */
    spoken: Text.optional(),
    /** Accepted English meanings; the first is the one shown. */
    en: Texts,
    /** Reviewed phrase answers, used for grading while `de` and `en[0]` stay primary. */
    alternatives: TranslationAlternatives.optional(),
    /** Near misses for English multiple choice. The question draws three from this bank. */
    decoys: z.array(Text).length(CHOICE_DECOY_COUNT).optional(),
    partOfSpeech: z.enum(['noun', 'verb', 'adjective', 'adverb', 'phrase', 'other']),
    /** Required for nouns, so EN→DE answers can require the article. */
    article: z.enum(['der', 'die', 'das']).optional(),
    plural: Text.optional(),
    notes: Text.optional(),
    /** A teaching card for a term that needs more context than its English gloss. */
    wordInfo: z.strictObject({ explanation: Text, fact: Text.optional() }).optional(),
    audioId: Id.optional(),
    /**
     * A compound word's parts, in order, each spelled as it appears in `de` (so they join to
     * exactly `de`), with that part's English. A linking letter (`-n-`, `-s-`) stays on the part
     * before it: `Bühnen` + `eingang`. Shown as a word breakdown outside drills.
     */
    parts: z.array(z.strictObject({ de: Text, en: Text })).min(2).optional(),
  })
  .refine((v) => v.partOfSpeech !== 'noun' || v.article !== undefined, {
    message: 'nouns must have an article',
    path: ['article'],
  })
  .refine((v) => v.parts === undefined || v.parts.map((p) => p.de).join('') === v.de, {
    message: 'parts must join to exactly the word (`de`)',
    path: ['parts'],
  })
  .superRefine((v, ctx) => {
    if (v.decoys) {
      const accepted = new Set([...v.en, ...(v.alternatives?.en ?? [])].map(normaliseAnswer))
      const seen = new Set<string>()
      v.decoys.forEach((decoy, i) => {
        const key = normaliseAnswer(decoy)
        const issue = !key ? 'choice decoy must have text'
          : accepted.has(key) ? 'choice decoy matches an accepted answer'
          : seen.has(key) ? 'duplicate choice decoy after grading normalization'
          : undefined
        if (issue) ctx.addIssue({ code: 'custom', message: issue, path: ['decoys', i] })
        seen.add(key)
      })
    }
    if (!v.alternatives) return
    if (v.partOfSpeech !== 'phrase') {
      ctx.addIssue({ code: 'custom', message: 'translation alternatives are only supported for phrases', path: ['alternatives'] })
      return
    }
    for (const language of ['en', 'de'] as const) {
      const alternatives = v.alternatives[language]
      if (!alternatives) continue
      const primary = language === 'en' ? v.en : [v.de]
      // Text already reports blank answers; they have no useful prefix comparison.
      if ([...primary, ...alternatives].some((answer) => normaliseAnswer(answer) === '')) continue
      const seen = new Set(primary.map(normaliseAnswer))
      alternatives.forEach((answer, i) => {
        const key = normaliseAnswer(answer)
        if (seen.has(key)) {
          ctx.addIssue({ code: 'custom', message: 'duplicate accepted answer after grading normalization', path: ['alternatives', language, i] })
        }
        seen.add(key)
      })
      // Existing answers remain valid as authored; alternatives must add no new conflict.
      const existing = new Set(prefixPairs(primary))
      const conflicts = prefixPairs([...primary, ...alternatives]).filter((pair) => !existing.has(pair))
      if (conflicts.length) {
        ctx.addIssue({ code: 'custom', message: `accepted answers have a typing prefix conflict: ${conflicts.join('; ')}`, path: ['alternatives', language] })
      }
    }
  })

const Example = z.strictObject({
  de: Text,
  en: Text,
  audioId: Id.optional(),
})

/** How many worked examples a grammar pattern shows. */
export const PATTERN_EXAMPLES = { min: 2, max: 4 } as const
/** How many variation prompts a grammar pattern asks. */
export const PATTERN_VARIATIONS = { min: 6, max: 10 } as const

/**
 * A single grammar pattern: 2–4 worked examples, then 6–10 prompts for the learner's own
 * variations.
 */
export const GrammarPattern = z.strictObject({
  id: Id,
  title: Text,
  explanation: Text.optional(),
  /** Shown before the pattern's lesson. */
  scene: Scene.optional(),
  examples: z.array(Example).min(PATTERN_EXAMPLES.min).max(PATTERN_EXAMPLES.max),
  variations: z
    .array(
      z.strictObject({
        /**
         * Unique within the pattern and never changed once published: review history is
         * keyed by `<pattern id>:<variation id>`, so it survives reordering variations.
         */
        id: Id,
        prompt: Text,
        /** Any of these is accepted as correct. */
        answers: Texts,
      }),
    )
    .min(PATTERN_VARIATIONS.min)
    .max(PATTERN_VARIATIONS.max),
})

/** How many model answers a conversation prompt shows, to compare the learner's reply with. */
export const MODEL_ANSWERS = { min: 2 } as const

/** One prompt in a conversation tree, with model answers and optional branches. */
export const ConversationNode = z.strictObject({
  id: Id,
  /** Who is speaking, e.g. "KBB", "Pförtner". Matched against the cast's speaker aliases for the voice. */
  speaker: Text,
  /** The cast character speaking (`docs/characters`), when the speaker label alone shouldn't decide the voice. */
  characterId: Id.optional(),
  prompt: Text,
  translation: Text.optional(),
  /**
   * The learner's situation and what to say, in English, shown under the line: "Your edition
   * has no letter C. Ask whether that's figure 17." Every node in the bundle has one.
   */
  task: Text.optional(),
  audioId: Id.optional(),
  modelAnswers: z.array(Text).min(MODEL_ANSWERS.min),
  /** Shown before this prompt is asked. */
  scene: Scene.optional(),
  /** Authored reply choices; each leads to another conversation node. */
  replies: z.array(z.strictObject({ label: Text, next: Id })).optional(),
})

/** One question on a story. */
export const StoryQuestion = z
  .strictObject({
    prompt: Text,
    /** `short` answers are graded by typed rules; `open` (in-depth) ones are self-graded. */
    kind: z.enum(['short', 'open']),
    /** Accepted answers (short) or model answers to compare against (open, at least `MODEL_ANSWERS.min`). */
    answers: Texts,
    /**
     * For a short question whose answer is an ordinal (`the second floor`): its value, and the
     * noun that may follow it, so `2`, `2nd` and `second` are accepted too (#171).
     */
    ordinal: z.strictObject({ value: z.number().int().min(1).max(10), noun: Text.optional() }).optional(),
  })
  .refine((q) => q.kind !== 'open' || q.answers.length >= MODEL_ANSWERS.min, {
    message: `an open question needs at least ${MODEL_ANSWERS.min} model answers`,
    path: ['answers'],
  })
  .refine((q) => q.kind === 'short' || q.ordinal === undefined, {
    message: 'only a short question can have an ordinal',
    path: ['ordinal'],
  })

/** A glossary key: one word of the story text in lower case, as written (`garderobe`, `zweiten`). */
const GlossaryWord = z.string().regex(/^\p{Ll}+(?:-\p{Ll}+)*$/u, 'a glossary key is one word in lower case')

/** A short comprehension story with questions. */
export const Story = z.strictObject({
  id: Id,
  title: Text,
  paragraphs: Texts,
  audioId: Id.optional(),
  /**
   * English for words in the text, shown when the learner taps one: keyed by the word in
   * lower case as written, so an inflected form gets the meaning it has here. Words not listed
   * fall back to the bundle's vocab (`de`, without a leading `sich`).
   */
  glossary: z.record(GlossaryWord, Text).optional(),
  questions: z.array(StoryQuestion).min(1),
})

/**
 * A line spoken by a cast character outside a lesson, e.g. the Inspizient's calls and the
 * Pförtner's directions in the Weg zur Bühne minigame. Like a conversation prompt, its
 * speaker picks the generated voice (see `src/tts`).
 */
export const SpokenLine = z
  .strictObject({
    id: Id,
    /** Who is speaking, e.g. "Inspizient", "Pförtner". Matched against the cast's speaker aliases for the voice. */
    speaker: Text,
    /** The cast character speaking (`docs/characters`), when the speaker label alone shouldn't decide the voice. */
    characterId: Id.optional(),
    de: Text,
    en: Text,
    audioId: Id.optional(),
    /**
     * A spoken reward: the checkpoint may play it when its character appears in the reward scene
     * (#109). Needs `characterId`, which picks the character and the voice.
     */
    reward: z.boolean().optional(),
  })
  .refine((l) => !l.reward || l.characterId !== undefined, {
    message: 'a reward line needs a characterId',
    path: ['characterId'],
  })

/**
 * A marking in an excerpt's map that the learner can tap to see it as a vocab card: what it
 * means (`vocabId`) and how a conductor says it in rehearsal (`usageId`, a phrase).
 */
export const ScoreMarkingCard = z.strictObject({
  /** The marking's `id` in the excerpt's map (its MEI `xml:id`). */
  markingId: Text,
  /** The vocab item for the marking; "Add to review" schedules its flashcards. */
  vocabId: Id,
  /** A vocab phrase: the marking as a conductor would say it in rehearsal. */
  usageId: Id,
})

/** An engraved score excerpt. Rendering assets come from the engraving pipeline. */
export const ScoreExcerpt = z.strictObject({
  id: Id,
  title: Text,
  composer: Text,
  work: Text,
  /** Where the music was taken from (edition, plate, URL). */
  source: Text,
  /** Licence or public-domain status of the source. */
  rights: Text,
  /** Paths relative to the content root. */
  svg: Text.optional(),
  map: Text.optional(),
  audioId: Id.optional(),
  /** Markings that become vocab cards when tapped; markings not listed aren't tappable. */
  markings: z.array(ScoreMarkingCard).optional(),
})

export const LessonType = z.enum(['vocab', 'grammar', 'conversation', 'story', 'score'])

/**
 * Whether a native speaker has checked a lesson's German. `pending` until someone has;
 * `checked` records who checked it and when.
 */
export const NativeCheck = z
  .strictObject({
    status: z.enum(['pending', 'checked']),
    /** Who checked it (name or initials). Required once checked. */
    by: Text.optional(),
    /** When it was checked, as `YYYY-MM-DD`. Required once checked. */
    date: z.iso.date().optional(),
    notes: Text.optional(),
  })
  .refine((c) => c.status !== 'checked' || (c.by !== undefined && c.date !== undefined), {
    message: 'a checked lesson needs "by" and "date"',
  })

/**
 * A character video in a lesson (#136): a post from the video feed (`docs/feed/posts-*.json`), by
 * its stable id, with its two comprehension questions. `before` plays it after the lesson's scene
 * and before its exercises; `after` plays it once the exercises are done, before the checkpoint.
 * The build fails if the post is unknown or has no published video.
 */
export const LessonVideo = z.strictObject({
  postId: Id,
  placement: z.enum(['before', 'after']),
})

/** A lesson: an ordered list of records of the kind its type names. */
export const Lesson = z.strictObject({
  id: Id,
  title: Text,
  type: LessonType,
  itemIds: z.array(Id).min(1),
  nativeCheck: NativeCheck.optional(),
  /** Shown before the lesson's exercises. */
  scene: Scene.optional(),
  /** Character videos, in order within each placement. */
  videos: z
    .array(LessonVideo)
    .min(1)
    .refine((videos) => new Set(videos.map((v) => v.postId)).size === videos.length, { message: 'a post is in the lesson twice' })
    .optional(),
})

/** A track (scenario or grammar strand): an ordered list of lessons. */
export const Track = z.strictObject({
  id: Id,
  title: Text,
  description: Text.optional(),
  /**
   * The track's cast: character ids from `docs/characters`, e.g. Ankommen's Karl and Mira. Lessons
   * in the track prefer them for their host character and checkpoint reward scene.
   */
  cast: z.array(Id).optional(),
  lessonIds: z.array(Id).min(1),
})

export const ContentBundle = z.strictObject({
  /** Content version. Increase it whenever published content changes. */
  version: z.int().positive(),
  tracks: z.array(Track),
  lessons: z.array(Lesson),
  vocab: z.array(VocabItem),
  grammar: z.array(GrammarPattern),
  conversations: z.array(ConversationNode),
  stories: z.array(Story),
  scores: z.array(ScoreExcerpt),
  /** Optional in the JSON: bundles written before lines existed have none. */
  lines: z.array(SpokenLine).default([]),
  audio: z.array(AudioClip),
})

export type AudioClip = z.infer<typeof AudioClip>
export type Scene = z.infer<typeof Scene>
export type ScenePose = z.infer<typeof ScenePose>
export type SceneLine = Scene['lines'][number]
export type VocabItem = z.infer<typeof VocabItem>
export type GrammarPattern = z.infer<typeof GrammarPattern>
export type ConversationNode = z.infer<typeof ConversationNode>
export type Story = z.infer<typeof Story>
export type StoryQuestion = z.infer<typeof StoryQuestion>
export type ScoreMarkingCard = z.infer<typeof ScoreMarkingCard>
export type ScoreExcerpt = z.infer<typeof ScoreExcerpt>
export type SpokenLine = z.infer<typeof SpokenLine>
export type LessonType = z.infer<typeof LessonType>
export type NativeCheck = z.infer<typeof NativeCheck>
export type Lesson = z.infer<typeof Lesson>
export type LessonVideo = z.infer<typeof LessonVideo>
export type Track = z.infer<typeof Track>
export type ContentBundle = z.infer<typeof ContentBundle>
