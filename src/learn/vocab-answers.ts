import type { VocabItem } from '../content/schema'
import { germanForm } from './german-form'
import { normaliseAnswer } from './grading'

/** Distinct answers under the typed grader's rules, keeping the first spelling shown. */
export function uniqueAnswers(answers: readonly string[]): string[] {
  const seen = new Set<string>()
  return answers.filter((answer) => {
    const key = normaliseAnswer(answer)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Canonical answers first, then a phrase's reviewed alternatives in this language. */
export function vocabAnswers(item: VocabItem, language: 'en' | 'de'): string[] {
  const primary = language === 'en' ? item.en : [germanForm(item)]
  const alternatives = item.partOfSpeech === 'phrase' ? item.alternatives?.[language] ?? [] : []
  return uniqueAnswers([...primary, ...alternatives])
}

/** Equivalent answers in either language make an item unsuitable as a wrong option. */
export function sharesVocabAnswer(item: VocabItem, other: VocabItem): boolean {
  return (['en', 'de'] as const).some((language) => {
    const own = new Set(vocabAnswers(item, language).map(normaliseAnswer))
    return vocabAnswers(other, language).some((answer) => own.has(normaliseAnswer(answer)))
  })
}
