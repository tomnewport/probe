import { expect, test, type BrowserContext, type Page } from '@playwright/test'

/**
 * J23: counting Wagner bars with Takt-Schlange. Spec: docs/journeys/j23-takt-schlange.md.
 *
 * One test per journey step, run in order on one page. The clock is paused, so the snake moves
 * only when the test lets it, and the test steers by reading the board.
 */

test.describe.configure({ mode: 'serial' })

type Direction = 'Up' | 'Down' | 'Left' | 'Right'
type Food = { x: number; y: number; bar: number }
const SIZE = 9
/** Time per step in each passage of four bars (STEP_MS.wagner). */
const STEP_MS = [500, 450, 400]

let context: BrowserContext
let page: Page
const errors: string[] = []

const game = () => page.locator('.minigame')
const status = () => game().locator('.schlange-status')
const target = async () => Number((await game().locator('.schlange-next').textContent())!.match(/^Next bar: Takt (\d+)$/)![1])
const board = () =>
  page.evaluate(() => {
    const cells = (sel: string) =>
      [...document.querySelectorAll<HTMLElement>(sel)].map((e) => ({ x: Number(e.dataset.x), y: Number(e.dataset.y), bar: Number(e.dataset.bar) }))
    return { head: cells('.schlange-segment[data-head]')[0], body: cells('.schlange-segment'), foods: cells('.schlange-food') }
  })

/** The first turn of the shortest way to `bar` that touches nothing else. */
function route({ head, body, foods }: { head: Food; body: Food[]; foods: Food[] }, bar: number): Direction {
  const goal = foods.find((f) => f.bar === bar)!
  const seen = new Set([...body, ...foods.filter((f) => f.bar !== bar)].map((c) => `${c.x},${c.y}`))
  const queue: { x: number; y: number; first?: Direction }[] = [head]
  while (queue.length) {
    const at = queue.shift()!
    for (const [d, dx, dy] of [['Up', 0, -1], ['Down', 0, 1], ['Left', -1, 0], ['Right', 1, 0]] as const) {
      const x = (at.x + dx + SIZE) % SIZE
      const y = (at.y + dy + SIZE) % SIZE
      if (seen.has(`${x},${y}`)) continue
      seen.add(`${x},${y}`)
      const first = at.first ?? d
      if (x === goal.x && y === goal.y) return first
      queue.push({ x, y, first })
    }
  }
  throw new Error(`no way to ${bar}`)
}

async function swipe(d: Direction) {
  const box = (await game().locator('.schlange-board').boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const [dx, dy] = { Up: [0, -40], Down: [0, 40], Left: [-40, 0], Right: [40, 0] }[d]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy)
  await page.mouse.up()
}

/** Steers to `bar`, one step of the clock at a time, until something is eaten. `index` is the bar's place in the round. */
async function goTo(bar: number, how: 'keys' | 'swipe', index = 0) {
  const said = await status().textContent()
  for (let i = 0; i < 40; i++) {
    const d = route(await board(), bar)
    if (how === 'swipe') await swipe(d)
    else await page.keyboard.press(`Arrow${d}`)
    await page.clock.runFor(STEP_MS[Math.floor(index / 4)])
    const now = await status().textContent()
    if (now && now !== said) return
  }
  throw new Error(`never reached ${bar}`)
}

async function expectNumbersClear() {
  // Every number is written out, on the screen, and clear of the others.
  const labels = game().locator('.schlange-number')
  for (const label of await labels.all()) await expect(label).toHaveText(/^(zwei|drei|vier|fünf|sechs|sieben|acht|neun)?tausend/)
  const boxes = await Promise.all((await labels.all()).map(async (l) => (await l.boundingBox())!))
  const { width } = page.viewportSize()!
  for (const [i, a] of boxes.entries()) {
    expect(a.x).toBeGreaterThanOrEqual(0)
    expect(a.x + a.width).toBeLessThanOrEqual(width)
    for (const b of boxes.slice(i + 1)) {
      const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
      expect(apart, 'numbers overlap').toBe(true)
    }
  }
}

test.beforeAll(async ({ browser }, testInfo) => {
  context = await browser.newContext(testInfo.project.use)
  page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.clock.install()
})

test.afterAll(async () => {
  await context.close()
})

test.afterEach(() => {
  expect(errors, 'console errors').toEqual([])
})

test('1. #53 Speed offers Takt-Schlange, whose Wagner pack counts in four-digit bars', async () => {
  await page.goto('./')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Course' }).click()
  await page.getByRole('main').getByRole('link', { name: /^Drills and games/ }).click()
  await page.getByRole('link', { name: 'Play: Takt-Schlange', exact: true }).click()
  await expect(page).toHaveURL(/#\/speed\/takt-schlange$/)
  await expect(game().getByRole('button', { name: 'Bars up to 999' })).toBeVisible()
  await game().getByRole('button', { name: 'Wagner: bars over 1000' }).click()
  await page.clock.pauseAt(Date.now() + 60_000)

  const { foods } = await board()
  expect(foods).toHaveLength(5)
  expect(foods.map((f) => f.bar)).toContain(await target())
  for (const f of foods) expect(f.bar).toBeGreaterThanOrEqual(1000)
  await expectNumbersClear()
})

test('2. #53 A decoy is explained and costs a life', async () => {
  const bar = await target()
  const { foods } = await board()
  await goTo(foods.find((f) => f.bar !== bar)!.bar, 'keys')
  await expect(status()).toHaveText(new RegExp(`^That was .+ Takt ${bar} is \\S*tausend\\S*\\.$`))
  await expect(game().locator('.schlange-facts')).toContainText('Lives 2')
  await game().getByRole('button', { name: 'Continue' }).click()
  expect(await target()).toBe(bar)
})

test('3. #53 Each next bar grows the snake, and the round ends after twelve', async () => {
  for (let i = 0; i < 12; i++) {
    const bar = await target()
    await expectNumbersClear()
    await goTo(bar, i % 2 ? 'keys' : 'swipe', i)
    await expect(status()).toHaveText(new RegExp(`^Richtig: Takt ${bar}, `))
    await expect(game().locator('.schlange-segment')).toHaveCount(4 + i)
  }
  await page.clock.runFor(4000)
  await expect(page.getByText(/^Final score: \d{3}$/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible()
})
