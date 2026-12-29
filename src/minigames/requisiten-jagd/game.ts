/**
 * Requisiten-Jagd: Ines, the Inspizientin, calls for a prop ("Wo ist der Degen?") and the
 * learner pops the bubble carrying it before its time runs out. The learner first picks a pack
 * (Requisite, Kostüm, Maske or Ring). Every called prop joins the learner's reviews with its
 * article, whether it was popped or missed.
 */
import { characterImg } from '../../characters/image'
import type { AudioClip } from '../../content/schema'
import { createAudioPlayer, type AudioPlayer } from '../../learn/first-exposure'
import { germanForm } from '../../learn/german-form'
import { keepInAudioCache } from '../../offline/audio-packs'
import { addToReview } from '../../phrasebook/deck'
import { setLessonProgress } from '../../shell/lesson'
import { SPEAKER_ICON } from '../../speed/drill-review'
import type { Minigame, MinigameContext, MinigameSession } from '../minigame'
import { PACKS, packProps, planRound, timeLimit, type Call, type Prop } from './props'

/** Never change once published: it is the route `#/speed/requisiten-jagd`. */
export const REQUISITEN_JAGD_ID = 'requisiten-jagd'

/** Points for popping the called prop in time: this plus one per full second left. */
export const POP_POINTS = 10
/** How often the countdown is updated. */
export const TICK_MS = 100
/** How long a popped prop is shown with its article before the next call. */
export const NEXT_MS = 1_300

/** The Inspizientin (`docs/characters/ines.md`). */
const INES = 'ines'

export interface RequisitenJagdOptions {
  /**
   * Makes the player for the calls. Defaults to the app's audio player: the line's clip, or speech
   * synthesis without one. Line clips are in no pack, so each is kept once it has played.
   */
  createPlayer?: (clips: readonly AudioClip[], base: string) => AudioPlayer
  /** The clock in ms; tests use fake timers. */
  now?: () => number
}

export function createRequisitenJagd(options: RequisitenJagdOptions = {}): Minigame {
  return {
    id: REQUISITEN_JAGD_ID,
    title: 'Requisiten-Jagd',
    description: 'Pop the prop the Inspizient calls for, and only that one, before time runs out.',
    start: (ctx) => startRound(ctx, options),
  }
}

/** The game, as registered. */
export const requisitenJagd = createRequisitenJagd()

function startRound(ctx: MinigameContext, options: RequisitenJagdOptions): MinigameSession {
  const doc = ctx.root.ownerDocument
  const now = options.now ?? (() => Date.now())
  const base = ctx.base ?? import.meta.env.BASE_URL
  const createPlayer =
    options.createPlayer ??
    ((clips, base) => createAudioPlayer({ clips, base, onPlayed: (url) => void keepInAudioCache(url) }))
  const player = createPlayer(ctx.content.audio, base)
  let stopped = false
  let interval: ReturnType<typeof setInterval> | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined
  const clearTimers = () => {
    // The countdown has stopped: the host character stops showing time running out (#117).
    ctx.timer?.(null)
    if (interval !== undefined) clearInterval(interval)
    if (timeout !== undefined) clearTimeout(timeout)
    interval = timeout = undefined
  }

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }
  /** German inside an English line, marked so screen readers read it as German. */
  const de = (text: string) => {
    const span = el('span', undefined, text)
    span.lang = 'de'
    return span
  }
  const picture = (prop: Prop) => {
    const icon = el('span', 'jagd-icon')
    icon.innerHTML = prop.icon
    return icon
  }

  const play = (calls: Call[]) => {
    const count = el('p', 'jagd-count activity-progress')
    const caller = el('div', 'jagd-caller')
    const callText = el('p', 'jagd-call')
    callText.lang = 'de'
    callText.setAttribute('aria-live', 'polite')
    const again = el('button', 'flashcards-listen scene-replay jagd-again')
    again.type = 'button'
    again.setAttribute('aria-label', 'Hear again')
    again.title = 'Hear again'
    again.innerHTML = SPEAKER_ICON
    caller.append(callText, again)
    // Ines is named in the text, so her picture is decorative; without the cast there is none.
    void ctx.cast?.then(
      (cast) => {
        const avatar = cast?.find((c) => c.characterId === INES)?.images?.avatar
        if (stopped || !avatar) return
        const img = characterImg({ ...avatar, alt: '' }, base, doc)
        img.classList.add('jagd-ines')
        caller.prepend(img)
      },
      () => {},
    )
    const stage = el('div', 'jagd-stage')
    const field = el('div', 'jagd-field')
    field.setAttribute('role', 'group')
    field.setAttribute('aria-label', 'Props')
    stage.append(field)
    const bar = el('div', 'jagd-bar')
    bar.setAttribute('aria-hidden', 'true')
    const timer = el('p', 'jagd-timer')
    timer.setAttribute('role', 'timer')
    const status = el('p', 'jagd-status')
    status.setAttribute('role', 'status')
    const actions = el('div', 'jagd-actions')
    ctx.root.replaceChildren(count, caller, stage, bar, timer, status, actions)

    let index = -1
    const speak = () => {
      const { call } = calls[index].prop
      void player({ audioId: call.audioId, text: call.de })
    }
    again.addEventListener('click', () => {
      if (!stopped) speak()
    })

    const next = () => {
      clearTimers()
      index++
      if (index >= calls.length) {
        ctx.end()
        return
      }
      const { prop, bubbles } = calls[index]
      const limit = timeLimit(index)
      const started = now()
      let over = false

      count.textContent = `Call ${index + 1} of ${calls.length}`
      setLessonProgress({ done: index, total: calls.length })
      callText.textContent = prop.call.de
      status.textContent = ''
      actions.replaceChildren()
      delete stage.dataset.outcome
      stage.dataset.limitMs = String(limit)
      stage.style.setProperty('--limit', `${limit}ms`)

      const buttons = new Map<Prop, { button: HTMLButtonElement; label: HTMLElement }>()
      for (const p of bubbles) {
        const button = el('button', 'jagd-bubble')
        button.type = 'button'
        button.dataset.prop = p.key
        const label = el('span', 'jagd-label', p.item.en[0])
        button.append(picture(p), label)
        button.addEventListener('click', () => pop(p))
        buttons.set(p, { button, label })
      }
      // A fresh set of bubbles, so the rise starts again from the bottom.
      field.replaceChildren(...[...buttons.values()].map((b) => b.button))
      buttons.get(bubbles[0])!.button.focus({ preventScroll: true })

      /** Marks a bubble and names it in German, with its article. */
      const reveal = (p: Prop, outcome: 'called' | 'wrong') => {
        const { button, label } = buttons.get(p)!
        button.dataset.outcome = outcome
        label.textContent = germanForm(p.item)
        label.lang = 'de'
      }

      /** Settles the call: stops the clock, shows the called prop and adds it to review. */
      const settle = (outcome: 'correct' | 'missed', ...said: (string | Node)[]) => {
        over = true
        clearTimers()
        for (const { button } of buttons.values()) button.setAttribute('aria-disabled', 'true')
        stage.dataset.outcome = outcome
        reveal(prop, 'called')
        timer.textContent = ''
        status.replaceChildren(...said)
        void review(prop).then((note) => {
          // Only while this call is still the one on screen.
          if (note && !stopped && calls[index]?.prop === prop) status.append(` ${note}`)
        })
      }

      const miss = (...why: (string | Node)[]) => {
        settle('missed', ...why, ' Ines called for: ', de(germanForm(prop.item)), '.')
        const cont = el('button', 'jagd-continue', 'Continue')
        cont.type = 'button'
        cont.addEventListener('click', next)
        actions.replaceChildren(cont)
        cont.focus()
      }

      const pop = (p: Prop) => {
        if (over || stopped) return
        if (p !== prop) {
          reveal(p, 'wrong')
          miss('Not ', de(germanForm(p.item)), '.')
          return
        }
        const points = POP_POINTS + Math.floor(Math.max(0, limit - (now() - started)) / 1000)
        ctx.addScore(points)
        settle('correct', de('Richtig:'), ' ', de(germanForm(prop.item)), `. +${points}.`)
        timeout = setTimeout(() => {
          if (!stopped) next()
        }, NEXT_MS)
      }

      const tick = () => {
        const elapsed = now() - started
        const left = Math.max(0, limit - elapsed)
        bar.style.setProperty('--left', String(left / limit))
        timer.textContent = `${Math.ceil(left / 1000)} s`
        ctx.timer?.(Math.min(1, elapsed / limit))
        if (elapsed >= limit) miss('Too late.')
      }
      tick()
      interval = setInterval(tick, TICK_MS)
      speak()
    }
    next()
  }

  /** Adds a called prop's cards to the deck; resolves to what to say about it, if anything. */
  const review = async (prop: Prop): Promise<string | undefined> => {
    try {
      const repo = await ctx.repo
      const { getReview, putReview } = repo ?? {}
      if (!repo || !getReview || !putReview) return undefined
      const added = await addToReview(
        { getReview: getReview.bind(repo), putReview: putReview.bind(repo) },
        prop.item.id,
        now(),
      )
      return added.length ? 'Added to your reviews.' : 'It’s already in your reviews.'
    } catch {
      return undefined
    }
  }

  const choosePack = () => {
    const playable = PACKS.map((pack) => ({ pack, props: packProps(ctx.content, pack) })).filter(
      ({ props }) => props.length >= 2,
    )
    if (playable.length === 0) {
      ctx.root.replaceChildren(el('p', 'jagd-status', 'There are no props to call for yet.'))
      return
    }
    const intro = el('p', 'jagd-intro', 'Ines calls for a prop. Pop it, and only it. Which department are you helping?')
    const packs = el('div', 'jagd-packs')
    packs.setAttribute('role', 'group')
    packs.setAttribute('aria-label', 'Choose a pack')
    for (const { pack, props } of playable) {
      const button = el('button', 'jagd-pack')
      button.type = 'button'
      button.dataset.pack = pack.id
      const title = de(pack.de)
      title.className = 'jagd-pack-title'
      const icons = el('span', 'jagd-pack-icons')
      icons.append(...props.slice(0, 3).map(picture))
      button.append(icons, title, ' ', el('span', 'jagd-pack-en', pack.en))
      button.addEventListener('click', () => play(planRound(props, ctx.random)))
      packs.append(button)
    }
    ctx.root.replaceChildren(intro, packs)
  }
  choosePack()

  return {
    stop() {
      stopped = true
      clearTimers()
      player.stop()
    },
  }
}
