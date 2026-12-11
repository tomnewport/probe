import type { VocabItem } from '../content/schema'

/** Fisher–Yates shuffle with an injectable random source. */
export function shuffle<T>(values: readonly T[], random: () => number): T[] {
  const out = [...values]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Draw from the item's vetted bank when it has one. The bundle validates these choices. */
export function authoredChoiceOptions(
  item: VocabItem,
  count: number,
  random: () => number,
): string[] | undefined {
  if (!item.decoys) return undefined
  const wrong = shuffle(item.decoys, random).slice(0, count - 1)
  return shuffle([item.en[0], ...wrong], random)
}
