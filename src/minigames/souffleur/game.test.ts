// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CastEntry } from '../../content/characters'
import type { ContentBundle } from '../../content/schema'
import type { Progress } from '../../learner/repository'
import type { MinigameRepository, MinigameResult } from '../minigame'
import { MINIGAMES, seededRandom } from '../registry'
import { runMinigame } from '../runner'
import {
  createSouffleur,
  GRAMMAR_TRACK_HASH,
  LINE_MS,
  LINE_POINTS,
  NEXT_MS,
  SOUFFLEUR_ID,
  souffleur,
} from './game'
import { LINES_PER_ROUND, OPTION_COUNT, planRound } from './lines'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../../content/bundle.json'), 'utf8')) as ContentBundle
const SEED = 11
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim()
/** The German parts of a status, each marked `lang="de"` for screen readers. */
const germanIn = (el: Element | null | undefined) => [...(el?.querySelectorAll('[lang="de"]') ?? [])].map((s) => s.textContent)
const firstGrammar = bundle.lessons.find((l) => l.type === 'grammar')!
const taught: Progress[] = [{ id: firstGrammar.id, status: 'completed', updatedAt: 0 }]

/** Lets promise callbacks run (the game reads progress before it starts). */
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

async function setup(
  progress: Progress[] = taught,
  repo?: Promise<MinigameRepository>,
  cast?: Promise<readonly CastEntry[] | undefined>,
) {
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  const ended: MinigameResult[] = []
  const game = createSouffleur({ base: '/app/' })
  const learner = repo ?? Promise.resolve({ addAttempt: vi.fn(), listProgress: vi.fn(async () => progress) })
  const run = runMinigame({ root, game, content: bundle, repo: learner, cast, random: seededRandom(SEED), onEnd: (r) => ended.push(r) })
  await flush()
  // The same plan the game makes from the same seed, content and progress.
  const lines = planRound(bundle, progress, seededRandom(SEED))
  const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)
  const options = () => [...root.querySelectorAll<HTMLButtonElement>('.souffleur-option')]
  const choose = (form: string) => options().find((b) => b.textContent === form)!.click()
  const button = (label: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b) === label)
  const score = () => text(q('.minigame-score'))
  return { root, run, ended, lines, q, options, choose, button, score }
}

describe('Souffleur', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is registered with a stable id', () => {
    expect(SOUFFLEUR_ID).toBe('souffleur')
    expect(MINIGAMES).toContain(souffleur)
  })

  it('shows a gapped line from a taught pattern, Toni, four options and a timer', async () => {
    const g = await setup()
    const line = g.lines[0]
    expect(line.patternId).toBe(firstGrammar.itemIds[0])
    expect(text(g.q('.souffleur-count'))).toBe(`Line 1 of ${LINES_PER_ROUND}`)
    expect(text(g.q('.souffleur-line'))).toBe(`${line.before} blank${line.after}`.trim())
    expect(g.q('.souffleur-line')!.getAttribute('lang')).toBe('de')
    expect(text(g.q('.souffleur-cue'))).toBe(line.cue)
    const toni = g.q<HTMLImageElement>('.souffleur-toni')!
    expect(toni.getAttribute('src')).toBe('/app/characters/toni-neutral.webp')
    expect(toni.alt).toBe('')
    const group = g.q('.souffleur-options')!
    expect(group.getAttribute('role')).toBe('group')
    expect(group.getAttribute('aria-describedby')).toBe(g.q('.souffleur-line')!.id)
    expect(g.options().map((b) => b.textContent)).toEqual(line.options)
    expect(g.options()).toHaveLength(OPTION_COUNT)
    expect(g.q('[role="timer"]')!.textContent).toBe(`${LINE_MS / 1000} s`)
    vi.advanceTimersByTime(3_000)
    expect(g.q('[role="timer"]')!.textContent).toBe(`${LINE_MS / 1000 - 3} s`)
    expect(Number(g.q<HTMLElement>('.souffleur-bar')!.style.getPropertyValue('--left'))).toBeCloseTo(0.7)
  })

  it('scores a right form with a time bonus, fills the gap, and moves on', async () => {
    const g = await setup()
    vi.advanceTimersByTime(2_000)
    g.choose(g.lines[0].answer)
    const points = LINE_POINTS + (LINE_MS - 2_000) / 1000
    expect(g.score()).toBe(`Score: ${points}`)
    expect(text(g.q('.souffleur-line'))).toBe(g.lines[0].de)
    expect(text(g.q('.souffleur-status'))).toBe(`Richtig: „${g.lines[0].de}“ +${points}`)
    expect(germanIn(g.q('.souffleur-status'))).toEqual(['Richtig:', `„${g.lines[0].de}“`])
    expect(g.q<HTMLImageElement>('.souffleur-toni')!.dataset.pose).toBe('reward')
    // Further taps on the answered line do nothing.
    g.options()[0].click()
    expect(g.score()).toBe(`Score: ${points}`)
    vi.advanceTimersByTime(NEXT_MS)
    expect(text(g.q('.souffleur-count'))).toBe(`Line 2 of ${LINES_PER_ROUND}`)
    expect(g.options().map((b) => b.textContent)).toEqual(g.lines[1].options)
    expect(document.activeElement).toBe(g.options()[0])
  })

  it('on a wrong form, Toni prompts the line and waits for Continue', async () => {
    const g = await setup()
    const line = g.lines[0]
    const wrong = line.options.find((o) => o !== line.answer)!
    g.choose(wrong)
    expect(g.score()).toBe('Score: 0')
    expect(text(g.q('.souffleur-status'))).toBe(`Not „${wrong}“. Toni prompts: „${line.de}“`)
    expect(germanIn(g.q('.souffleur-status'))).toEqual([`„${wrong}“`, `„${line.de}“`])
    expect(text(g.q('.souffleur-line'))).toBe(line.de)
    expect(g.options().find((b) => b.textContent === wrong)!.dataset.wrong).toBe('true')
    expect(g.options().find((b) => b.textContent === line.answer)!.dataset.correct).toBe('true')
    expect(g.options().every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true)
    vi.advanceTimersByTime(LINE_MS * 2)
    expect(text(g.q('.souffleur-count'))).toBe(`Line 1 of ${LINES_PER_ROUND}`)
    const cont = g.button('Continue')!
    expect(document.activeElement).toBe(cont)
    cont.click()
    expect(text(g.q('.souffleur-count'))).toBe(`Line 2 of ${LINES_PER_ROUND}`)
  })

  it('when time runs out the singer dries and Toni prompts', async () => {
    const g = await setup()
    vi.advanceTimersByTime(LINE_MS - 3_000)
    // In the last third Toni gets ready to prompt.
    expect(g.q<HTMLImageElement>('.souffleur-toni')!.dataset.pose).toBe('action')
    vi.advanceTimersByTime(3_000)
    expect(text(g.q('.souffleur-status'))).toBe(`The singer dried. Toni prompts: „${g.lines[0].de}“`)
    expect(germanIn(g.q('.souffleur-status'))).toEqual([`„${g.lines[0].de}“`])
    expect(g.button('Continue')).toBeDefined()
    g.choose(g.lines[0].answer)
    expect(g.score()).toBe('Score: 0')
  })

  it('ends after the last line with the score', async () => {
    const g = await setup()
    for (const line of g.lines) {
      g.choose(line.answer)
      vi.advanceTimersByTime(NEXT_MS)
    }
    expect(g.ended).toHaveLength(1)
    expect(g.ended[0].gameId).toBe(SOUFFLEUR_ID)
    expect(g.ended[0].score).toBe(g.lines.length * (LINE_POINTS + LINE_MS / 1000))
  })

  it('with no grammar taught yet, says so and links to the grammar lessons', async () => {
    const g = await setup([{ id: firstGrammar.id, status: 'started', updatedAt: 0 }])
    expect(text(g.q('.souffleur-empty'))).toMatch(/Finish a Grammatik lesson first/)
    expect(g.root.querySelector<HTMLAnchorElement>(`a[href="${GRAMMAR_TRACK_HASH}"]`)).not.toBeNull()
    expect(bundle.tracks.some((t) => `#/syllabus/${t.id}` === GRAMMAR_TRACK_HASH)).toBe(true)
    expect(g.options()).toHaveLength(0)
    expect(g.ended).toHaveLength(0)
  })

  it('treats unreadable progress as nothing taught', async () => {
    const g = await setup(taught, Promise.reject(new Error('no db')))
    expect(g.q('.souffleur-empty')).not.toBeNull()
  })

  it("uses Toni's content-hashed pose URLs from the cast", async () => {
    const toniEntry = {
      characterId: 'toni',
      images: {
        poses: {
          neutral: { src: 'characters/toni-neutral.webp?v=aaaa1111', alt: '' },
          action: { src: 'characters/toni-action.webp?v=bbbb2222', alt: '' },
          reward: { src: 'characters/toni-reward.webp?v=cccc3333', alt: '' },
        },
      },
    } as unknown as CastEntry
    const g = await setup(taught, undefined, Promise.resolve([toniEntry]))
    const toni = g.q<HTMLImageElement>('.souffleur-toni')!
    expect(toni.getAttribute('src')).toBe('/app/characters/toni-neutral.webp?v=aaaa1111')
    vi.advanceTimersByTime(LINE_MS - 3_000)
    expect(toni.getAttribute('src')).toBe('/app/characters/toni-action.webp?v=bbbb2222')
  })

  it('falls back to the plain pose path when the cast is missing or fails', async () => {
    const g = await setup(taught, undefined, Promise.reject(new Error('offline')))
    expect(g.q<HTMLImageElement>('.souffleur-toni')!.getAttribute('src')).toBe('/app/characters/toni-neutral.webp')
    expect(g.options()).toHaveLength(OPTION_COUNT)
  })

  it('fetches the poses not yet shown when the round starts, so they are cached for offline', async () => {
    const created: HTMLImageElement[] = []
    const createElement = document.createElement.bind(document)
    const spy = vi.spyOn(document, 'createElement').mockImplementation(((tag: string, opts?: ElementCreationOptions) => {
      const node = createElement(tag, opts)
      if (node instanceof HTMLImageElement) created.push(node)
      return node
    }) as typeof document.createElement)
    try {
      await setup()
    } finally {
      spy.mockRestore()
    }
    const srcs = created.map((i) => i.getAttribute('src'))
    expect(srcs).toContain('/app/characters/toni-action.webp')
    expect(srcs).toContain('/app/characters/toni-reward.webp')
  })

  it('hides Toni when a pose cannot be fetched, and shows her again when one loads', async () => {
    const g = await setup()
    const toni = g.q<HTMLImageElement>('.souffleur-toni')!
    toni.dispatchEvent(new Event('error'))
    expect(toni.hidden).toBe(true)
    // The game carries on without her.
    g.choose(g.lines[0].answer)
    expect(text(g.q('.souffleur-status'))).toMatch(/^Richtig/)
    toni.dispatchEvent(new Event('load'))
    expect(toni.hidden).toBe(false)
  })

  it('stops its timers when the learner leaves', async () => {
    const g = await setup()
    g.run.stop()
    vi.advanceTimersByTime(LINE_MS * 2)
    expect(g.button('Continue')).toBeUndefined()
    expect(g.ended).toHaveLength(0)
  })
})
