// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ContentBundle, type Story } from '../content/schema'
import { createGlossary, GLOSS_HINT, NO_GLOSS, renderStoryLesson, storyTokens, type StoryAnswer } from './story'

// Fixture stories (not course content), so these tests don't depend on what is published.
const first: Story = {
  id: 'story.one',
  title: 'Die erste Probe',
  paragraphs: ['Die Probe beginnt um zehn.', 'Bitte pünktlich sein!'],
  audioId: 'audio.story.one',
  glossary: { beginnt: 'begins', die: 'the' },
  questions: [
    { prompt: 'When does it begin?', kind: 'short', answers: ['at ten', 'ten', '10'] },
    { prompt: 'What are you asked to do?', kind: 'open', answers: ['Be on time.', 'To be punctual.'] },
  ],
}
const second: Story = {
  id: 'story.two',
  title: 'Die zweite Probe',
  paragraphs: ['Heute keine Probe.'],
  questions: [{ prompt: 'Is there a rehearsal today?', kind: 'short', answers: ['no'] }],
}
const vocab = [
  { de: 'die Probe', en: ['the rehearsal'] },
  { de: 'Probe', en: ['rehearsal', 'trial'] },
  { de: 'sich einsingen', en: ['to warm up'] },
]

describe('storyTokens', () => {
  it('splits words from the spaces, digits and punctuation between them, keeping every character', () => {
    const text = 'Vor „Nacht“ keine Luft, zwei Takte nach 12. Bühnen-Probe!'
    const tokens = storyTokens(text)
    expect(tokens.map((t) => t.text).join('')).toBe(text)
    expect(tokens.filter((t) => t.word).map((t) => t.text)).toEqual(['Vor', 'Nacht', 'keine', 'Luft', 'zwei', 'Takte', 'nach', 'Bühnen-Probe'])
  })
})

describe('createGlossary', () => {
  const gloss = createGlossary(vocab)
  it('uses the story’s own gloss first, ignoring case', () => {
    expect(gloss(first, 'Beginnt')).toBe('begins')
    expect(gloss(first, 'Die')).toBe('the')
  })
  it('falls back to the vocab’s first meaning, ignoring case and a leading sich', () => {
    expect(gloss(first, 'Probe')).toBe('rehearsal')
    expect(gloss(first, 'einsingen')).toBe('to warm up')
  })
  it('has nothing for an unknown word', () => {
    expect(gloss(first, 'pünktlich')).toBeUndefined()
  })
})

describe('renderStoryLesson', () => {
  let container: HTMLElement
  beforeEach(() => {
    document.body.innerHTML = '<div id="c"></div>'
    container = document.getElementById('c')!
  })
  const q = <T extends Element = HTMLElement>(s: string) => container.querySelector(s) as T | null
  const buttonNamed = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!
  const words = () => [...container.querySelectorAll<HTMLButtonElement>('.story-word')]
  const type = (text: string) => {
    const field = q<HTMLInputElement>('input')!
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const render = (extra: Partial<Parameters<typeof renderStoryLesson>[1]> = {}) => {
    const answers: StoryAnswer[] = []
    const onComplete = vi.fn()
    let t = 1000
    renderStoryLesson(container, {
      stories: [first, second],
      gloss: createGlossary(vocab),
      onAnswer: (a) => answers.push(a),
      onComplete,
      now: () => (t += 500),
      ...extra,
    })
    return { answers, onComplete }
  }

  it('shows the story title (focused) and its text, every word a button', () => {
    render()
    expect(q('.story-title')!.textContent).toBe('Die erste Probe')
    expect(document.activeElement).toBe(q('.story-title'))
    expect(q('.story-text')!.lang).toBe('de')
    expect([...container.querySelectorAll('.story-text p')].map((p) => p.textContent)).toEqual(first.paragraphs)
    expect(words().map((w) => w.textContent)).toEqual(['Die', 'Probe', 'beginnt', 'um', 'zehn', 'Bitte', 'pünktlich', 'sein'])
    expect(q('.story-gloss')!.textContent).toBe(GLOSS_HINT)
    expect(q('.story-gloss')!.getAttribute('role')).toBe('status')
  })

  it('keeps punctuation on the same line as the word it touches', () => {
    const quoted: Story = { ...first, paragraphs: ['Er sagt „toi, toi“ und geht.', 'Ja!'] }
    renderStoryLesson(container, { stories: [quoted], gloss: () => undefined })
    const units = [...container.querySelectorAll('.story-text .story-unit')]
    expect(units.map((u) => u.textContent)).toEqual(['„toi,', 'toi“', 'geht.', 'Ja!'])
    for (const unit of units) {
      expect(unit.querySelectorAll('.story-word')).toHaveLength(1)
      expect(unit.childNodes.length).toBeGreaterThan(1)
    }
    // Words with only spaces around them stay bare buttons; the text and the tappable words are unchanged.
    expect(words().map((w) => w.textContent)).toEqual(['Er', 'sagt', 'toi', 'toi', 'und', 'geht', 'Ja'])
    expect(words()[0].parentElement!.tagName).toBe('P')
    expect([...container.querySelectorAll('.story-text p')].map((p) => p.textContent)).toEqual(quoted.paragraphs)
    // The unit only helps if the stylesheet stops it wrapping.
    const css = readFileSync(resolve(__dirname, '../style.css'), 'utf8')
    expect(css).toMatch(/\.story-unit\s*\{[^}]*white-space:\s*nowrap/)
  })

  it('translates a tapped word, or says there is no translation', () => {
    render()
    words()[1].click()
    expect(q('.story-gloss')!.textContent).toBe('Probe: rehearsal')
    expect(words()[1].getAttribute('aria-current')).toBe('true')
    words()[6].click()
    expect(q('.story-gloss')!.textContent).toBe(`pünktlich: ${NO_GLOSS}`)
    expect(words()[1].hasAttribute('aria-current')).toBe(false)
  })

  it('keeps one word in the tab order and moves between words with the arrow keys, Home and End', () => {
    render()
    const tabbable = () => words().filter((w) => w.tabIndex === 0)
    expect(tabbable()).toEqual([words()[0]])
    words()[0].focus()
    words()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(document.activeElement).toBe(words()[1])
    expect(tabbable()).toEqual([words()[1]])
    words()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    expect(document.activeElement).toBe(words()[7])
    words()[7].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect(document.activeElement).toBe(words()[6])
    words()[6].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(document.activeElement).toBe(words()[0])
  })

  it('offers Listen only with a player, and plays the story’s audio', () => {
    render()
    expect(buttonNamed('Listen')).toBeUndefined()
    container.replaceChildren()
    const playStory = Object.assign(vi.fn(() => Promise.resolve()), { stop: vi.fn() })
    render({ playStory })
    buttonNamed('Listen').click()
    expect(playStory).toHaveBeenCalledWith({ audioId: 'audio.story.one', text: first.paragraphs.join(' ') })
  })

  it('plays one sentence at a time, only with a player (#241)', () => {
    render()
    expect(q('.story-play')).toBeNull()
    container.replaceChildren()
    const playStory = Object.assign(vi.fn(() => Promise.resolve()), { stop: vi.fn() })
    render({ playStory })
    const plays = [...container.querySelectorAll<HTMLButtonElement>('.story-play')]
    expect(plays.map((b) => b.getAttribute('aria-label'))).toEqual(['Play sentence 1', 'Play sentence 2'])
    plays[1].click()
    expect(playStory.stop).toHaveBeenCalled()
    expect(playStory).toHaveBeenCalledWith({ audioId: 'tts.story.one.sentence.2', text: 'Bitte pünktlich sein!' })
  })

  it('keeps the story audio playing between questions, stopping it only for the next story and at the end', () => {
    const playStory = Object.assign(vi.fn(() => Promise.resolve()), { stop: vi.fn() })
    const { onComplete } = render({ playStory })
    buttonNamed('Listen').click()
    playStory.stop.mockClear()
    type('ten')
    buttonNamed('Continue').click()
    expect(q('.story-question .flashcards-progress')!.textContent).toBe('Question 2 of 2')
    expect(playStory.stop).not.toHaveBeenCalled()
    q<HTMLTextAreaElement>('textarea')!.value = 'Be punctual.'
    q<HTMLFormElement>('form')!.requestSubmit()
    buttonNamed('Understood').click()
    expect(q('.story-title')!.textContent).toBe('Die zweite Probe')
    expect(playStory.stop).toHaveBeenCalledTimes(1)
    type('no')
    buttonNamed('Continue').click()
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(playStory.stop).toHaveBeenCalledTimes(2)
  })

  it('grades a short answer by the typed rules, then Continue moves to the next question', () => {
    const { answers } = render()
    expect(q('.story-question .flashcards-progress')!.textContent).toBe('Question 1 of 2')
    expect(q('label')!.textContent).toBe('When does it begin?')
    type('At Ten')
    expect(answers).toHaveLength(1)
    expect(answers[0]).toMatchObject({ kind: 'short', index: 0, story: { id: 'story.one' }, result: { outcome: 'correct', input: 'At Ten' } })
    expect(document.activeElement).toBe(buttonNamed('Continue'))
    buttonNamed('Continue').click()
    expect(q('.story-question .flashcards-progress')!.textContent).toBe('Question 2 of 2')
    expect(document.activeElement).toBe(q('textarea'))
    // The story text stays on screen for every question.
    expect(words()).toHaveLength(8)
  })

  it('shows the answer to a missed short question, which counts as answered', () => {
    const { answers } = render()
    buttonNamed("I don't know").click()
    expect(q('.typed-answer-feedback')!.textContent).toBe('Answer: at ten')
    expect(answers[0]).toMatchObject({ kind: 'short', result: { outcome: 'revealed' } })
  })

  it('compares an open answer with every model answer, with no automatic grading, then the learner grades it', () => {
    const { answers } = render()
    type('ten')
    buttonNamed('Continue').click()
    const field = q<HTMLTextAreaElement>('textarea')!
    expect(q('label')!.textContent).toBe('What are you asked to do?')
    // An empty answer isn't compared.
    q<HTMLFormElement>('form')!.requestSubmit()
    expect(q('textarea')).toBe(field)
    field.value = '  I must be there on time.  '
    q<HTMLFormElement>('form')!.requestSubmit()

    expect(q('.story-yours')!.textContent).toBe('You wrote:I must be there on time.')
    expect(document.activeElement).toBe(q('.story-yours'))
    expect([...container.querySelectorAll('.conversation-models li')].map((li) => li.textContent)).toEqual(first.questions[1].answers)
    // Self-grade only: nothing marks the answer right or wrong before the learner does.
    expect(answers).toHaveLength(1)
    expect(container.querySelector('[data-outcome]')).toBeNull()
    expect([...container.querySelectorAll('.conversation-grade')].map((b) => b.textContent)).toEqual(['Missed', 'Understood', 'Natural'])

    buttonNamed('Understood').click()
    expect(answers[1]).toEqual({
      kind: 'open',
      story: first,
      index: 1,
      question: first.questions[1],
      text: 'I must be there on time.',
      grade: 'understood',
      responseMs: 500,
    })
    // On to the next story, its title focused.
    expect(q('.story-title')!.textContent).toBe('Die zweite Probe')
    expect(document.activeElement).toBe(q('.story-title'))
    expect(q('.flashcards-progress')!.textContent).toBe('Story 2 of 2')
  })

  it('completes once, after the last question of the last story', () => {
    const { answers, onComplete } = render()
    type('10')
    buttonNamed('Continue').click()
    q<HTMLTextAreaElement>('textarea')!.value = 'Be punctual.'
    q<HTMLFormElement>('form')!.requestSubmit()
    buttonNamed('Missed').click()
    expect(onComplete).not.toHaveBeenCalled()
    type('no')
    buttonNamed('Continue').click()
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(answers.map((a) => [a.story.id, a.index])).toEqual([
      ['story.one', 0],
      ['story.one', 1],
      ['story.two', 0],
    ])
    expect(q('.flashcards-done')!.textContent).toBe('Story complete.')
    expect(document.activeElement).toBe(q('.flashcards-done'))
  })

  it('refuses an open question with fewer than two model answers', () => {
    const thin: Story = { ...second, questions: [{ prompt: 'Why?', kind: 'open', answers: ['Because.'] }] }
    expect(() => renderStoryLesson(container, { stories: [thin], gloss: () => undefined })).toThrow(/at least 2 model answers/)
  })
})

describe('the course’s stories', () => {
  const bundle = ContentBundle.parse(JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')))
  const gloss = createGlossary(bundle.vocab)

  it('have English for every word a learner can tap', () => {
    for (const story of bundle.stories) {
      const missing = story.paragraphs
        .flatMap(storyTokens)
        .filter((t) => t.word && gloss(story, t.text) === undefined)
        .map((t) => t.text)
      expect(missing, story.id).toEqual([])
    }
  })

  it('give every in-depth question at least two model answers', () => {
    for (const story of bundle.stories) {
      for (const question of story.questions.filter((q) => q.kind === 'open')) {
        expect(question.answers.length, `${story.id}: ${question.prompt}`).toBeGreaterThanOrEqual(2)
      }
    }
  })
})

describe('the KBB floor question (#171)', () => {
  const bundle = ContentBundle.parse(JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')))
  const story = bundle.stories.find((s) => s.questions.some((q) => q.prompt === 'Which floor is the KBB on?'))!
  const question = story.questions.find((q) => q.prompt === 'Which floor is the KBB on?')!

  const answer = (text: string, commit: boolean) => {
    document.body.innerHTML = '<div id="c"></div>'
    const answers: StoryAnswer[] = []
    renderStoryLesson(document.getElementById('c')!, {
      stories: [{ ...story, audioId: undefined, questions: [question] }],
      gloss: createGlossary(bundle.vocab),
      onAnswer: (a) => answers.push(a),
      onComplete: () => {},
    })
    const field = document.querySelector<HTMLInputElement>('.story-question input')!
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    if (commit) field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    return { answers, feedback: document.querySelector('.typed-answer-feedback')!.textContent }
  }

  it('is in the story that places the KBB im zweiten Stock', () => {
    expect(story.paragraphs.join(' ')).toContain('im zweiten Stock')
    expect(question.ordinal).toEqual({ value: 2, noun: 'floor' })
  })

  it('accepts 2, 2nd, second, second floor and the second floor as correct', () => {
    for (const text of ['2', '2nd', 'second', 'second floor', 'the second floor']) {
      const { answers, feedback } = answer(text, true)
      expect(answers, text).toHaveLength(1)
      expect(answers[0].kind === 'short' && answers[0].result.outcome, text).toBe('correct')
      expect(feedback, text).not.toContain('Not quite')
    }
  })

  it('keeps floors 1 and 3 wrong', () => {
    for (const text of ['1', '3', '3rd floor']) {
      const { answers, feedback } = answer(text, true)
      expect(answers[0].kind === 'short' && answers[0].result.outcome, text).toBe('wrong')
      expect(feedback, text).toBe('Not quite. Answer: the second floor')
    }
  })
})
