import type { Plugin } from 'vite'
import { loadContentFile } from './validate'

/** Validates the content bundle at the start of every build (and dev server start); invalid content fails the build. */
export function contentValidation(file: string): Plugin {
  return {
    name: 'probe:content-validation',
    buildStart() {
      this.addWatchFile(file)
      loadContentFile(file)
    },
  }
}
