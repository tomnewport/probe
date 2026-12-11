import type { Minigame, MinigameContext, MinigameSession } from '../minigame'
import { fragmentSvg } from './notation'
import { COLUMNS, isMatchable, LABELS, pace, ROWS, ScoreFallRound, type Block } from './round'

export const SCORE_FALL_ID = 'score-fall'

export const scoreFall: Minigame = {
  id: SCORE_FALL_ID,
  title: 'Score Fall',
  description: 'Read falling fragments of music and clear the notation named in the prompt.',
  start: startScoreFall,
}

export function startScoreFall(ctx: MinigameContext): MinigameSession {
  const doc = ctx.root.ownerDocument
  const win = doc.defaultView!
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
    const node = doc.createElement(tag)
    node.className = className
    if (text) node.textContent = text
    return node
  }
  const button = (className: string, text?: string) => {
    const node = el('button', className, text)
    node.type = 'button'
    return node
  }

  const root = el('div', 'score-fall')
  const help = el('div', 'score-fall-help')
  const start = button('minigame-play', 'Start round')
  help.append(
    el('p', '', 'Choose a fragment to enlarge it. Choose it again to break it if it contains the named feature. A miss skips to a new feature.'),
    el('p', '', 'Break three fragments before the timer resets. Clear two identical time signatures, key signatures or tempos in one prompt to break their neighbours too.'),
    el('p', '', 'The fragments fall faster as you play. The round ends when one lands in the top row.'),
    start,
  )

  const panel = el('div', 'score-fall-panel')
  const header = el('div', 'score-fall-header')
  const prompt = el('p', 'score-fall-prompt')
  prompt.setAttribute('aria-live', 'polite')
  const status = el('p', 'score-fall-status')
  status.setAttribute('role', 'status')
  const time = el('p', 'score-fall-time')
  const clock = el('progress', 'score-fall-clock')
  clock.setAttribute('aria-label', 'Time left for the feature')
  const voice = button('score-fall-voice', 'Voice')
  voice.setAttribute('aria-label', 'Voice: read prompts aloud')
  voice.setAttribute('aria-pressed', 'false')
  voice.hidden = !win.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined'

  const preview = el('div', 'score-fall-preview')
  preview.setAttribute('aria-label', 'Enlarged fragment')
  const board = el('div', 'score-fall-grid')
  board.setAttribute('role', 'group')
  board.setAttribute('aria-label', 'Falling score fragments, 6 columns by 16 rows')
  board.style.backgroundSize = `${100 / COLUMNS}% ${100 / ROWS}%`
  const topRow = el('div', 'score-fall-top-row')
  topRow.style.height = `${100 / ROWS}%`
  board.append(topRow)
  header.append(prompt, time, voice)
  panel.append(header, clock, status, preview, board)
  panel.hidden = true
  root.append(help, panel)
  ctx.root.append(root)

  const buttons = new Map<number, HTMLButtonElement>()
  let round: ScoreFallRound | undefined
  let selected: number | undefined
  let timer: number | undefined
  let startedAt = 0
  let deadline = 0
  let windowMs = 0
  let nextDrop = 0
  let voiceOn = false

  const say = () => {
    if (!voiceOn || !round) return
    const utterance = new SpeechSynthesisUtterance(LABELS[round.feature])
    utterance.lang = 'en-GB'
    win.speechSynthesis.cancel()
    win.speechSynthesis.speak(utterance)
  }

  function showFeature(now: number) {
    if (!round) return
    windowMs = pace(now - startedAt).promptMs
    deadline = now + windowMs
    prompt.textContent = `Find: ${LABELS[round.feature]}`
    const instruction = isMatchable(round.feature) ? ' · Match two identical markings' : ''
    status.textContent = `0 of 3 breaks${instruction}`
    setSelected(undefined)
    say()
  }

  function setSelected(block: Block | undefined) {
    if (selected !== undefined) buttons.get(selected)?.setAttribute('aria-pressed', 'false')
    selected = block?.id
    preview.replaceChildren()
    if (block) {
      buttons.get(block.id)?.setAttribute('aria-pressed', 'true')
      const { fragment } = block
      const detail = [LABELS[fragment.note], fragment.time && `${fragment.time} time`, fragment.key, fragment.tempo]
      const notation = fragmentSvg(doc, fragment)
      const description = el('span', 'visually-hidden', detail.filter(Boolean).join(', '))
      description.setAttribute('role', 'status')
      preview.append(notation, description)
    } else {
      preview.append(el('span', '', 'Select a fragment to enlarge it.'))
    }
  }

  function showBoard() {
    if (!round) return
    const ids = new Set(round.blocks.map((block) => block.id))
    let restoreFocus = false
    for (const [id, piece] of buttons) {
      if (ids.has(id)) continue
      restoreFocus ||= doc.activeElement === piece
      piece.remove()
      buttons.delete(id)
    }

    for (const block of round.blocks) {
      let piece = buttons.get(block.id)
      if (!piece) {
        piece = button('score-fall-block')
        piece.setAttribute('aria-label', `Score fragment ${block.id}`)
        piece.setAttribute('aria-pressed', 'false')
        piece.append(fragmentSvg(doc, block.fragment))
        piece.style.left = `${100 * block.column / COLUMNS}%`
        piece.style.width = `calc(${100 * block.fragment.width / COLUMNS}% - 1px)`
        piece.style.height = `calc(${100 / ROWS}% - 1px)`
        buttons.set(block.id, piece)
        board.append(piece)
        piece.addEventListener('click', () => hit(block))
      }
      piece.style.top = `${100 * block.row / ROWS}%`
    }
    if (restoreFocus) (buttons.values().next().value ?? prompt).focus({ preventScroll: true })
  }

  function advance(now: number) {
    if (!round) return
    if (now >= deadline) {
      round.nextFeature()
      showFeature(now)
    }
    if (now >= nextDrop) {
      if (round.drop()) {
        stop()
        ctx.end()
        return
      }
      nextDrop = now + pace(now - startedAt).dropMs
      showBoard()
    }
    const left = Math.max(0, deadline - now)
    time.textContent = `${(left / 1000).toFixed(1)} s`
    clock.value = left / windowMs
  }

  function hit(block: Block) {
    const now = win.performance.now()
    advance(now)
    if (!round?.blocks.includes(block)) return
    if (block.id !== selected) {
      setSelected(block)
      return
    }
    const result = round.breakBlock(block.id)
    ctx.addScore(result.removed)
    if (result.changed) showFeature(now)
    else setSelected(undefined)
    const progress = `${round.breaks} of 3 breaks`
    const message = result.removed === 0 ? 'Miss. New feature.'
      : result.matched ? `Match. ${result.removed} cleared. ${result.changed ? 'New feature.' : progress}`
      : result.changed ? 'Three breaks. New feature.'
      : `${progress}${isMatchable(round.feature) ? ' · Match two identical markings' : ''}`
    status.textContent = message
    showBoard()
    advance(now)
  }

  function stop() {
    if (timer !== undefined) win.clearInterval(timer)
    if (voiceOn) win.speechSynthesis.cancel()
    round = undefined
  }

  voice.addEventListener('click', () => {
    voiceOn = !voiceOn
    voice.setAttribute('aria-pressed', String(voiceOn))
    if (voiceOn) say()
    else win.speechSynthesis.cancel()
  })

  start.addEventListener('click', () => {
    round = new ScoreFallRound(ctx.random)
    startedAt = win.performance.now()
    nextDrop = startedAt + pace(0).dropMs
    help.hidden = true
    panel.hidden = false
    showFeature(startedAt)
    showBoard()
    advance(startedAt)
    prompt.tabIndex = -1
    prompt.focus({ preventScroll: true })
    timer = win.setInterval(() => advance(win.performance.now()), 50)
  }, { once: true })

  return { stop }
}
