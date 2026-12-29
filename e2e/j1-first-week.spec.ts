import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'

/**
 * J1: a new singer's first session and next day (MVP). Spec: docs/journeys/j1-first-week.md.
 *
 * One test per journey step, run in order on one page. A step that can't pass yet is
 * `test.fixme` with the issue that delivers it in its title; that issue's builder changes it
 * to `test`. Answers are found the way a learner would (pick an option, or "I don't know" and
 * remember what is revealed), so the test doesn't depend on particular content.
 */

test.describe.configure({ mode: 'serial' })

const DAY = 24 * 60 * 60 * 1000
// A fixed local morning, so "today" and "tomorrow" are stable whatever time the test runs.
const START = new Date(2026, 2, 3, 9, 0, 0).getTime()

let context: BrowserContext
let page: Page
const errors: string[] = []

const main = () => page.getByRole('main')
const session = () => page.locator('#today').getByRole('region', { name: 'Today’s practice', exact: true })
const go = () => session().getByRole('link', { name: /^Continue: / })
const nav = (name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true })

test.beforeAll(async ({ browser }, testInfo) => {
  context = await browser.newContext(testInfo.project.use)
  page = await context.newPage()
  // The host character turns up only sometimes (APPEAR_CHANCE); here it always does when due.
  await page.addInitScript(() => Object.assign(window, { __probeReactionRoll: 0 }))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    // Step 7 opens a conversation offline whose clip was never played, so it isn't cached: the browser
    // logs the failed load and the app speaks the line instead.
    const uncachedClip = m.text().includes('net::ERR_FAILED') && m.location().url.includes('/content/tts/')
    if (m.type() === 'error' && !uncachedClip) errors.push(m.text())
  })
  await page.clock.setFixedTime(START)
})

test.afterAll(async () => {
  await context.close()
})

test.afterEach(() => {
  expect(errors, 'console errors').toEqual([])
})

test('1. First open: Today shows the day’s count and one Continue button for the first lesson', async () => {
  await page.goto('./')
  // Let the service worker take control now, as it would after a first visit, so step 7 can go offline.
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  // 30 minutes a day: four lessons and four Speed drills, counted with no noun.
  await expect(session().getByText('0 of 8 today')).toBeAttached()
  await expect(session().getByText('8 to go')).toBeVisible()
  // One button, on the first screen, and nothing else to choose from.
  await expect(go()).toHaveText('Continue')
  await expect(go()).toHaveAccessibleName(/^Continue: At the stage door, lesson/)
  await expect(go()).toBeInViewport()
  await expect(main().locator('#today').getByRole('link')).toHaveCount(1)
  // The steps ahead: a lesson, then a Speed drill.
  await expect(session().getByRole('listitem').first()).toContainText('At the stage door')
  await expect(session().getByRole('listitem').nth(1)).toContainText('Listening drill')
  await expect(main().getByRole('feed')).toHaveCount(0)
})

test('2. #133 #110 Continue opens the lesson: a short scene, then its exercises', async () => {
  await go().click()
  await expect(page).toHaveURL(/#\/syllabus\/ankommen\.pfoertner\.vocab$/)
  await expect(main().getByText(/aren’t available yet/)).toHaveCount(0)

  // Karl greets Mira at the stage door: tap through the lines, with the English on request.
  const scene = main().getByRole('region', { name: 'Scene' })
  await expect(scene).toBeVisible()
  await expect(scene.getByRole('img', { name: 'Karl, action pose' })).toBeVisible()
  await expect(scene.getByRole('img', { name: 'Mira, neutral pose' })).toBeVisible()
  await expect(scene.getByText('Karl · Pförtner', { exact: true })).toBeVisible()
  // Wait for the poses to load, so the stage is at its full height for the layout checks.
  await expect
    .poll(() => scene.locator('img').evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).complete)))
    .toBe(true)
  // Before any scrolling, Next is on screen and not under the phone tab bar.
  const next = scene.getByRole('button', { name: 'Next' })
  await expect(next).toBeInViewport()
  expect(await uncovered(next), 'Next is not covered').toBe(true)
  // On a small phone, focusing the line's EN switch scrolls it clear of the sticky Next.
  const viewport = page.viewportSize()
  await page.setViewportSize({ width: 375, height: 667 })
  await page.evaluate(() => window.scrollTo(0, 0))
  const reveal = scene.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'EN' })
  await reveal.focus()
  await expect(reveal).toBeInViewport()
  expect(await uncovered(reveal), 'focused EN switch is not covered').toBe(true)
  if (viewport) await page.setViewportSize(viewport)
  // The bubble has a speaker icon to hear the line again, and a small Skip sits above it.
  await expect(scene.getByRole('button', { name: 'Replay line' })).toBeVisible()
  await expect(scene.getByRole('button', { name: 'Skip scene' })).toHaveText('Skip')
  await reveal.click()
  await expect(scene.getByText(/^Good morning!/)).toBeVisible()
  await expect(reveal).toHaveAttribute('aria-pressed', 'true')
  for (let line = 0; line < 4 && (await scene.getByRole('button', { name: 'Next' }).isVisible()); line++) {
    await scene.getByRole('button', { name: 'Next' }).click()
  }
  await scene.getByRole('button', { name: 'Continue' }).click()
  await expect(scene).toHaveCount(0)

  await expect(main().getByRole('group', { name: 'Choose the English' })).toBeVisible()
  // In a session: no tab bar; the header has ✕, the ⋯ menu, and the lesson's progress, "1 of 10"
  // with a segment per word (the current one marked).
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden()
  await expect(page.getByRole('link', { name: 'Leave session' })).toBeVisible()
  await expect(page.getByRole('banner').getByLabel('More')).toBeVisible()
  const progress = page.getByRole('banner').getByRole('progressbar', { name: 'Progress' })
  await expect(progress).toHaveAttribute('aria-valuetext', '1 of 10')
  await expect(page.getByRole('banner').getByText('1 of 10', { exact: true })).toBeVisible()
  await expect(progress.locator('.session-progress-segment')).toHaveCount(10)
  await expect(progress.locator('.session-progress-now')).toHaveCount(1)
})

test('3–4. #133 #109 #117 Working through every card ends on the checkpoint, with a character reward', async ({}, testInfo) => {
  // The lesson's host character teaches on a "New word" card: decorative, low on the right,
  // above the options and never over them.
  const reaction = main().locator('.flashcards-card .reaction-slot .character-reaction')
  await expect(reaction).toHaveAttribute('data-intent', 'teaching')
  await expect(reaction).toHaveAttribute('aria-hidden', 'true')
  const options = (await main().getByRole('group', { name: 'Choose the English' }).boundingBox())!
  const character = (await reaction.boundingBox())!
  expect(character.height).toBe(96)
  expect(character.y + character.height).toBeLessThanOrEqual(options.y + 1)
  expect(character.x + character.width).toBeGreaterThan(options.x + options.width / 2)
  // The prompt's text never runs under the character, here or on a typed card, however long it is.
  await expectPromptClearOfCharacter()
  await toFirstTypedCard(main())
  await expectPromptClearOfCharacter()

  if (testInfo.project.name === 'phone') {
    const viewport = page.viewportSize()!
    await page.setViewportSize({ ...viewport, height: 480 })
    const answer = main().getByRole('textbox')
    await answer.fill('the stage door keeper')
    await main().getByRole('button', { name: 'Continue', exact: true }).click()
    const prompt = main().locator('.flashcards-prompt')
    await expect(prompt).toHaveText('der Bühneneingang')
    await answer.fill('t')
    await main().getByRole('button', { name: "I don't know" }).click()
    const feedback = main().locator('.typed-answer-feedback')
    const continueButton = main().getByRole('button', { name: 'Continue', exact: true })
    await expect(feedback).toHaveText('Answer: the stage door')
    await expect(prompt.locator('.word-part')).toHaveCount(2)
    await expect(prompt).toBeFocused()
    for (const element of [feedback, prompt, continueButton]) {
      await expect.poll(() => uncovered(element), { message: `${element} is clear of the tab bar` }).toBe(true)
    }
    await page.setViewportSize(viewport)
  }

  await playLesson(main())
  const checkpoint = main()
  await expect(checkpoint.getByRole('heading', { name: 'Lesson complete' })).toBeVisible()
  // The reward scene (or, if it can't play, a character's reward still) in a 16:9 card.
  const reward = checkpoint.locator('.checkpoint-reward')
  await expect(reward.locator('video, img')).toBeVisible()
  const box = (await reward.boundingBox())!
  expect(box.width / box.height).toBeCloseTo(16 / 9, 1)
  // Back to Today first (#253), or straight on to the session's next step: a Speed drill after a lesson.
  const practice = checkpoint.getByRole('navigation', { name: 'What next' })
  await expect(practice.getByRole('link', { name: 'Back to Today', exact: true })).toBeVisible()
  await expect(practice.getByRole('link', { name: /^Next: Listening drill/ })).toBeVisible()
  await expect(checkpoint.locator('.checkpoint').getByRole('link')).toHaveCount(2)
})

test('5. #120 #253 Back on Today, Continue plays the Speed drill, which ends with a result and Continue to the next lesson', async () => {
  await main().getByRole('link', { name: 'Back to Today', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await expect(session().getByText('1 of 8 today', { exact: true })).toBeAttached()
  await main().getByRole('link', { name: /^Continue: Listening drill/ }).click()
  await expect(page).toHaveURL(/#\/speed\//)
  // Like a learner, plays again until at least one answer is right, so the chart has data.
  let scored = false
  for (let round = 0; round < 5; round++) {
    await playDrill(main())
    const result = main().locator('.listening-drill-done')
    await expect(result).toBeVisible()
    scored = !/^0 of/.test((await result.textContent()) ?? '')
    if (scored || round === 4) break
    await main().getByRole('button', { name: 'Play again' }).click()
  }
  expect(scored, 'no correct answer in 5 rounds').toBe(true)
  // #173 Every phrase asked, right or wrong, is a tap away under the misses.
  const [right, answered] = /^(\d+) of (\d+) right/.exec((await main().locator('.listening-drill-done').textContent()) ?? '')!.slice(1).map(Number)
  const review = main().locator('.drill-review')
  if (right < answered) await expect(review.locator(':scope > ol > li')).toHaveCount(answered - right)
  await review.getByText(`Show all ${answered} phrases`).click()
  await expect(review.locator('details li')).toHaveCount(answered)
  await expect(main().getByRole('link', { name: /^Continue: Signing in/ })).toBeVisible()

  // The drill's correct answers are saved as attempts, so the Progress screen's Speed chart has data.
  // The result keeps the session screen: ✕ leaves it.
  await page.getByRole('link', { name: 'Leave session' }).click()
  await nav('Course').click()
  await main().getByRole('link', { name: /^Progress/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible()
  const speed = main().getByRole('region', { name: 'Speed' })
  await expect(speed.getByText(/No correct answers yet/)).toHaveCount(0)
  await expect(speed.getByRole('img', { name: /median seconds by day/ }).first()).toBeVisible()

  await nav('Today').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
})

test('6. #133 The next lesson starts from Continue, and Today and the Course count the finished one', async () => {
  await go().click()
  await expect(page).toHaveURL(/#\/syllabus\/ankommen\.pfoertner\.gespraech$/)
  await expect(main().getByText(/aren’t available yet/)).toHaveCount(0)

  // In a session the tab bar is hidden; ✕ leaves for Today.
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden()
  await page.getByRole('link', { name: 'Leave session' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await expect(nav('Today')).toBeVisible()
  await expect(go()).toHaveAccessibleName(/^Continue: Signing in/)
  // A lesson and a drill done today.
  await expect(session().getByText('2 of 8 today', { exact: true })).toBeAttached()

  await nav('Course').click()
  await expect(main().getByText('1 of 8 lessons done')).toBeVisible()
  await nav('Today').click()
})

test('7. Offline: Today and the current lesson still load from the cache', async () => {
  await context.setOffline(true)
  try {
    await page.goto('./')
    await expect(page.locator('#status')).toHaveText('Offline')
    await expect(go()).toBeVisible()
    await go().click()
    await expect(page.getByRole('heading', { level: 1, name: 'Course' })).toBeVisible()
    await expect(main().getByRole('heading', { level: 2 }).first()).toBeVisible()
  } finally {
    await context.setOffline(false)
  }
})

test('8. #123 Next day: the session warms up with the reviews due, cleared from Today in one tap', async () => {
  await page.clock.setFixedTime(START + DAY)
  await page.goto('./')
  await expect(go()).toHaveAttribute('href', '#/reviews')
  await go().click()
  await playLesson(main(), /reviewed/i)
  // The summary keeps the session screen: ✕ leaves for Today.
  await page.getByRole('link', { name: 'Leave session' }).click()
  await expect(go()).not.toHaveAttribute('href', '#/reviews')
})

test('11. #226 Every other day, a minigame fills the first Speed step', async () => {
  const game = session().locator('.session-step-game')
  await expect(game).toHaveCount(1)
  await expect(game).toContainText('Speed game')
})

test('10. #32 A story lesson: tap a word for its English, answer the questions, compare with model answers', async () => {
  await page.goto('./#/syllabus/ankommen.hoeren')
  await expect(main().getByRole('heading', { level: 2, name: 'Listening: first day' })).toBeVisible()
  await expect(main().getByText(/coming soon|aren’t available yet/)).toHaveCount(0)

  // #241 Each sentence plays on its own.
  await expect(main().getByRole('button', { name: 'Play sentence 1', exact: true })).toBeVisible()

  // Tap-to-translate: any word of the text shows its English.
  const text = main().locator('.story-text')
  const word = text.locator('.story-word').nth(1)
  const tapped = (await word.textContent()) ?? ''
  await word.click()
  const gloss = main().getByRole('status').filter({ hasText: tapped }).first()
  await expect(gloss).toHaveText(new RegExp(`^${tapped}: .+`))
  await expect(gloss).not.toContainText('No translation')

  // Answers every question of every story: short ones with "I don't know", in-depth ones in a
  // full sentence, compared with the model answers and self-graded.
  for (let step = 0; step < 40; step++) {
    if (await main().getByRole('heading', { name: 'Lesson complete' }).isVisible()) break
    const cont = main().getByRole('button', { name: 'Continue' })
    if (await cont.isVisible()) {
      await cont.click()
      continue
    }
    const grade = main().getByRole('group', { name: 'How did you do?' })
    if (await grade.isVisible()) {
      await expect(main().getByText('Model answers:')).toBeVisible()
      expect(await main().locator('.conversation-models li').count()).toBeGreaterThanOrEqual(2)
      await grade.getByRole('button', { name: 'Understood' }).click()
      // Grading moves on: to the next question, the next story or the checkpoint.
      await expect(grade).toHaveCount(0)
      continue
    }
    const essay = main().locator('textarea')
    if (await essay.isVisible()) {
      await essay.fill('I think it is in the text.')
      await main().getByRole('button', { name: 'Compare' }).click()
      await expect(main().getByText('You wrote:')).toBeVisible()
      continue
    }
    const dontKnow = main().getByRole('button', { name: "I don't know" })
    if (await dontKnow.isVisible()) {
      await dontKnow.click()
      continue
    }
    if (await main().getByText('Story complete.').isVisible()) continue
    throw new Error(`Nothing to answer in:\n${await main().innerText()}`)
  }
  await expect(main().getByRole('heading', { name: 'Lesson complete' })).toBeVisible()
})

/**
 * Plays typed-answer and multiple-choice cards like a learner who knows nothing at first:
 * picks the first option or says "I don't know", remembers the answer that is revealed, and
 * types it when the card comes back. Stops when `done` (the checkpoint heading by default)
 * appears.
 */
/**
 * The card's prompt keeps clear of the host character while it is on: the 96 px character rises
 * from the right end of the reaction slot, and the prompt's text ends before it, so any prompt wraps before the
 * character instead of running under it. The text itself is measured (not the prompt's box, which
 * doesn't grow when a word overflows it). On a 360 px phone it also checks the longest German
 * words in the content, which can't wrap at a space, in a copy of the prompt.
 */
async function expectPromptClearOfCharacter() {
  const measure = () =>
    main()
      .locator('.flashcards-card')
      .evaluate((card, words: string[]) => {
        const slot = card.querySelector(':scope > .reaction-slot')!
        // The room is made only while the character is on (it comes once a lesson at most), so
        // stand one in if it has already left.
        const stand = slot.querySelector('.character-reaction') ? null : slot.appendChild(document.createElement('div'))
        stand?.classList.add('character-reaction')
        const zone = slot.getBoundingClientRect().right - 96
        const prompt = card.querySelector('.flashcards-prompt')!
        const textRight = (el: Element) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          return Math.max(...[...range.getClientRects()].map((r) => r.right))
        }
        const rights: Record<string, number> = { prompt: textRight(prompt) }
        for (const word of words) {
          const probe = prompt.cloneNode() as HTMLElement
          probe.removeAttribute('id')
          probe.lang = 'de'
          probe.textContent = word
          prompt.after(probe)
          rights[word] = textRight(probe)
          probe.remove()
        }
        stand?.remove()
        return { zone, rights }
      }, longWords)
  const { zone, rights } = await measure()
  for (const [text, right] of Object.entries(rights)) expect(right, text).toBeLessThanOrEqual(zone)
  const viewport = page.viewportSize()
  await page.setViewportSize({ width: 360, height: 780 })
  try {
    const narrow = await measure()
    for (const [text, right] of Object.entries(narrow.rights)) expect(right, `${text} at 360 px`).toBeLessThanOrEqual(narrow.zone)
  } finally {
    if (viewport) await page.setViewportSize(viewport)
  }
}

/** Long German vocab from the content that has no space to wrap at. */
const longWords = ['die Bühnenorchesterprobe', 'die Sicherheitseinweisung', 'die Orchesterhauptprobe']

/** Picks options (and Continue) on the "New word" cards until the first typed card is showing. */
async function toFirstTypedCard(root: Locator) {
  const field = root.getByRole('textbox').and(root.locator(':not([readonly]):not([disabled])'))
  const choice = root.getByRole('group', { name: 'Choose the English' })
  const cont = root.getByRole('button', { name: 'Continue' })
  for (let step = 0; step < 50; step++) {
    if (await field.first().isVisible()) return
    // An answered card waits for Continue with its options disabled.
    const open = choice.locator('button:not([aria-disabled="true"])').first()
    if (await cont.isVisible()) await cont.click()
    else if (await open.isVisible()) await open.click()
    else await page.waitForTimeout(100)
  }
  await expect(field.first()).toBeVisible()
}

async function playLesson(root: Locator, done: RegExp = /^Lesson complete$/) {
  const known = new Map<string, string>()
  for (let step = 0; step < 500; step++) {
    if (await root.getByRole('heading', { name: done }).isVisible()) return
    if (await root.getByText(done).first().isVisible()) return

    const cont = root.getByRole('button', { name: 'Continue' })
    if (await cont.isVisible()) {
      await cont.click()
      continue
    }
    const choice = root.getByRole('group', { name: 'Choose the English' })
    if (await choice.isVisible()) {
      const open = choice.locator('button:not([aria-disabled="true"])').first()
      if (await open.isVisible()) await open.click()
      else await page.waitForTimeout(100)
      continue
    }
    const field = root.getByRole('textbox').last()
    if ((await field.isVisible()) && (await field.isEditable())) {
      const key = await field.evaluate((input) => {
        const prompt = document.getElementById(input.getAttribute('aria-describedby') ?? '')
        const label = (input as HTMLInputElement).labels?.[0]
        return `${label?.textContent ?? ''}|${prompt?.textContent ?? ''}`
      })
      const answer = known.get(key)
      if (answer) {
        const input = await field.elementHandle()
        await field.fill(answer)
        // Accepted on the keystroke that makes it correct (the next card may already be showing);
        // otherwise Enter commits this field's answer.
        if (await input!.evaluate((el) => el.isConnected && !(el as HTMLInputElement).readOnly)) {
          await input!.press('Enter')
        }
      } else {
        await root.getByRole('button', { name: "I don't know" }).click()
        const revealed = root.getByRole('status').locator('strong').last()
        known.set(key, (await revealed.textContent()) ?? '')
      }
      continue
    }
    // After the last answer the renderer shows its own done line while the answers are saved,
    // then the result screen replaces it (possibly since the checks above): wait for that, and
    // only that.
    const finished = root.getByRole('heading', { name: done }).or(root.getByText(done)).first()
    const completeMarker = root.locator('[data-complete="true"], .flashcards-done').first()
    if ((await completeMarker.isVisible()) || (await finished.isVisible())) {
      await expect(finished).toBeVisible()
      return
    }
    // Nothing to act on at this instant. The checks above are one-shot, and a screen can still be
    // rendering its first card: the Reviews screen reads the cards due from IndexedDB after it is
    // shown, so its session board is briefly empty. Wait (with the usual expect timeout) for
    // something to act on, then go round again; only if nothing appears is there no card.
    const editable = root.getByRole('textbox').and(root.locator(':not([readonly]):not([disabled])'))
    const actionable = cont.or(choice).or(editable).or(completeMarker).or(finished)
    try {
      await expect(actionable.first()).toBeVisible()
    } catch {
      throw new Error(`No card to answer in:\n${await root.innerText()}`)
    }
  }
  throw new Error('Gave up after 500 steps')
}

/** Plays a drill to the end by choosing the first option each time, whatever the drill. */
async function playDrill(root: Locator) {
  for (let step = 0; step < 200; step++) {
    // The result: Continue to the session's next step (or, outside a session, a link to Today).
    if (await root.getByRole('link', { name: /^Continue: |Today/ }).first().isVisible()) return
    if (await root.getByRole('heading', { name: 'Drill complete' }).isVisible()) return
    const cont = root.getByRole('button', { name: /^(Continue|Next)$/ })
    if (await cont.isVisible()) {
      await cont.click()
      continue
    }
    const option = root.getByRole('button').filter({ hasNotText: /Listen again|Play again|Stop/ }).first()
    await option.click()
  }
  throw new Error('Drill did not end after 200 steps')
}

/** True when nothing is drawn over the top or bottom edge of the element (centre column). */
async function uncovered(target: Locator): Promise<boolean> {
  return target.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2
    return [r.top + 2, r.bottom - 2].every((y) => el.contains(document.elementFromPoint(x, y)))
  })
}
