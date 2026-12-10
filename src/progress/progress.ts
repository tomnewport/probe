import type { LearnerRepository } from '../learner/repository'
import type { ScreenId } from '../shell/routes'
import type { CastEntry } from '../content/characters'
import { loadModulePictures, renderModulePictures, type ModuleContent } from './module-pictures'
import { DAY_NAMES, DAY_NAMES_LONG, exerciseTypeLabel, formatSeconds, speedWeek, weekStart, type SpeedSeries } from './speed'

export type ProgressRepository = Pick<LearnerRepository, 'listAttempts' | 'listProgress' | 'getSetting' | 'setSetting'>

export interface ProgressOptions {
  /** The element inside the Progress screen, below its `h1`, that the screen renders into. */
  root: HTMLElement
  repo: Promise<ProgressRepository>
  content: Promise<ModuleContent>
  cast?: Promise<readonly CastEntry[] | undefined>
  base?: string
  /** The clock, in epoch ms (tests pass a fixed one). */
  now?: () => number
}

export interface ProgressScreen {
  /** Call whenever the shell shows a screen; returns when Progress has re-rendered. */
  onScreen(screen: ScreenId): Promise<void>
}

const SCREEN: ScreenId = 'progress'
const SVG_NS = 'http://www.w3.org/2000/svg'

// Chart geometry, in viewBox units. Each day gets a slot; bars hang from a shared baseline.
const SLOT = 40
const BAR = 24
const TOP = 20 // room for the value label above the tallest bar
const PLOT = 90
const BASELINE = TOP + PLOT
const WIDTH = SLOT * 7
const HEIGHT = BASELINE + 24

/**
 * The Progress screen's speed metric: for this week (Monday to Sunday, local
 * time), the median response time per exercise type per day, worked out from
 * the attempts stored on the device.
 *
 * Each exercise type gets its own small bar chart (one bar per day, all on the
 * same scale), so there is no colour legend to decode. Lower is better, and the
 * screen says so. Each chart is an image whose accessible name lists every
 * day's value, and the same figures are available as a table.
 */
export function mountProgress({ root, repo, content, cast, base, now = Date.now }: ProgressOptions): ProgressScreen {
  const doc = root.ownerDocument
  let token = 0
  let current: ScreenId | undefined

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string) => {
    const node = doc.createElementNS(SVG_NS, tag)
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value))
    if (text !== undefined) node.textContent = text
    return node
  }

  const dayValue = (seconds: number | null) => (seconds === null ? 'no answers' : formatSeconds(seconds))

  const chart = ({ medianSeconds }: SpeedSeries, scaleMax: number, label: string) => {
    const image = svg('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img', class: 'speed-chart' })
    image.setAttribute(
      'aria-label',
      `${label}, median seconds by day, lower is better: ` +
        medianSeconds.map((s, i) => `${DAY_NAMES_LONG[i]} ${dayValue(s)}`).join(', '),
    )
    image.append(svg('line', { x1: 0, x2: WIDTH, y1: BASELINE, y2: BASELINE, class: 'speed-baseline' }))
    medianSeconds.forEach((seconds, i) => {
      const cx = i * SLOT + SLOT / 2
      if (seconds !== null) {
        // At least 2 units tall so a very fast day still shows a bar.
        const h = Math.max(2, (seconds / scaleMax) * PLOT)
        const x = cx - BAR / 2
        const y = BASELINE - h
        const r = Math.min(4, h / 2)
        // Rounded top corners, square at the baseline.
        const d = `M${x},${BASELINE}V${y + r}Q${x},${y} ${x + r},${y}H${x + BAR - r}Q${x + BAR},${y} ${x + BAR},${y + r}V${BASELINE}Z`
        image.append(svg('path', { d, class: 'speed-bar' }))
        image.append(svg('text', { x: cx, y: y - 4, class: 'speed-value' }, seconds.toFixed(1)))
      } else {
        image.append(svg('text', { x: cx, y: BASELINE - 4, class: 'speed-value speed-none' }, '–'))
      }
      image.append(svg('text', { x: cx, y: BASELINE + 16, class: 'speed-day' }, DAY_NAMES[i]))
    })
    return image
  }

  const table = (series: SpeedSeries[]) => {
    const t = el('table', undefined, 'speed-table')
    t.append(el('caption', 'Median seconds per correct answer (lower is better)'))
    const head = el('tr')
    const dayHeader = el('th', 'Day')
    dayHeader.scope = 'col'
    head.append(dayHeader)
    for (const s of series) {
      const th = el('th', exerciseTypeLabel(s.exerciseType))
      th.scope = 'col'
      head.append(th)
    }
    t.append(el('thead'))
    t.tHead!.append(head)
    const body = el('tbody')
    DAY_NAMES_LONG.forEach((day, i) => {
      const row = el('tr')
      const th = el('th', day)
      th.scope = 'row'
      row.append(th, ...series.map((s) => el('td', s.medianSeconds[i] === null ? '–' : formatSeconds(s.medianSeconds[i]!))))
      body.append(row)
    })
    t.append(body)
    return t
  }

  const speedView = (series: SpeedSeries[]) => {
    const section = el('section', undefined, 'speed')
    const h2 = el('h2', 'Speed')
    h2.id = 'progress-speed-title'
    section.setAttribute('aria-labelledby', h2.id)
    section.append(h2)
    section.append(
      el('p', 'Median time to answer correctly, per day this week (Monday to Sunday), for each kind of exercise.'),
    )
    const hint = el('p', undefined, 'speed-hint')
    hint.append(el('strong', 'Lower is better:'), ' shorter bars mean faster answers.')
    section.append(hint)
    if (series.length === 0) {
      section.append(el('p', 'No correct answers yet this week. Practise to see your speed here.'))
      return section
    }
    const slowest = Math.max(...series.flatMap((s) => s.medianSeconds.filter((v): v is number => v !== null)))
    const scaleMax = Math.max(1, Math.ceil(slowest))
    for (const s of series) {
      const label = exerciseTypeLabel(s.exerciseType)
      const figure = el('figure', undefined, 'speed-figure')
      figure.append(el('figcaption', label), chart(s, scaleMax, label))
      section.append(figure)
    }
    const details = el('details', undefined, 'speed-details')
    // The table scrolls sideways on its own if there are many exercise types.
    const wrap = el('div', undefined, 'speed-table-wrap')
    wrap.append(table(series))
    details.append(el('summary', 'Show as a table'), wrap)
    section.append(details)
    return section
  }

  async function render(): Promise<void> {
    const mine = ++token
    try {
      const at = now()
      const learner = await repo
      const monday = weekStart(at)
      const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7)
      const [attempts, completed, bundle, characters] = await Promise.all([
        learner.listAttempts({ from: monday.getTime(), to: nextMonday.getTime() }),
        learner.listProgress(),
        content,
        cast?.catch(() => undefined),
      ])
      const pictures = await loadModulePictures(bundle, completed, characters, learner)
      if (mine !== token) return
      root.replaceChildren(
        renderModulePictures(doc, pictures, { base }),
        speedView(speedWeek(attempts, at).series),
      )
    } catch {
      if (mine !== token) return
      root.replaceChildren(el('p', 'Your progress is unavailable right now.'))
    }
  }

  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible' && current === SCREEN) void render()
  })

  return {
    onScreen(screen) {
      current = screen
      if (screen === SCREEN) return render()
      token++
      return Promise.resolve()
    },
  }
}
