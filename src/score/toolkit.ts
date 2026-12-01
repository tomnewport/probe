import createVerovioModule from 'verovio/wasm'
import { VerovioToolkit } from 'verovio/esm'

/** Loads Verovio (WebAssembly) and returns a toolkit. Build-time only: never imported by the app. */
export async function createToolkit(): Promise<VerovioToolkit> {
  return new VerovioToolkit(await createVerovioModule())
}
