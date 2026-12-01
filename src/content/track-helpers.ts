import type { ConversationNode } from './schema'
import { normaliseAnswer } from '../learn/grading'

// Helpers shared by the content-track tests (ankommen-track.test.ts, probe-track.test.ts).

/**
 * Pairs of accepted answers for one item where one is a strict prefix of the other, after
 * normalisation. A typed answer is accepted on the keystroke that matches, so the longer form
 * could never be typed in full: the rest would spill into the next card. The one exception is
 * a longer form that only adds final punctuation (`…Moment` and `…Moment!`, as grammar answers
 * list both): the typed-answer field clears a field holding only `.`, `!`, `?` or spaces, so
 * that punctuation never spills into the next card.
 */
export function prefixPairs(answers: readonly string[]): string[] {
  const norm = answers.map(normaliseAnswer)
  const onlyAddsFinalPunctuation = (a: string, b: string) => /^[\s.!?]+$/.test(b.slice(a.length))
  return norm.flatMap((a) =>
    norm.filter((b) => b !== a && b.startsWith(a) && !onlyAddsFinalPunctuation(a, b)).map((b) => `${a} < ${b}`),
  )
}

/** Node ids reachable from `root` through replies, `root` first. */
export function reachableNodes(conversations: ReadonlyMap<string, ConversationNode>, root: string): string[] {
  const seen: string[] = []
  const visit = (id: string) => {
    if (seen.includes(id)) return
    seen.push(id)
    for (const r of conversations.get(id)?.replies ?? []) visit(r.next)
  }
  visit(root)
  return seen
}
