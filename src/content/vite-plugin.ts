import type { Plugin } from 'vite'
import { defaultCastDir, loadContentWithCast } from './validate'

/**
 * Validates the content bundle and the cast sheets (`docs/characters`) at the start of every
 * build (and dev server start). Invalid content, an invalid cast or an unknown `characterId`
 * fails the build; a speaker with no cast match is a warning.
 */
export function contentValidation(file: string, castDir = defaultCastDir(file)): Plugin {
  return {
    name: 'probe:content-validation',
    buildStart() {
      this.addWatchFile(file)
      const { warnings } = loadContentWithCast(file, castDir)
      for (const w of warnings) this.warn(w)
    },
  }
}
