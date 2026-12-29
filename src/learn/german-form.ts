import type { VocabItem } from '../content/schema'

/** The German form with its article for nouns (`der Pförtner`), otherwise as written. */
export function germanForm(item: VocabItem): string {
  return item.partOfSpeech === 'noun' && item.article ? `${item.article} ${item.de}` : item.de
}

/** What a voice should say for the item: its `spoken` spelling when it has one, else `germanForm`. */
export function spokenForm(item: VocabItem): string {
  return item.spoken ?? germanForm(item)
}
