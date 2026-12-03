// Writes the web copies of the character reactions and reward scenes (src/media/cli.ts) through Vite's module runner. See README "Character animations".
import { runnerImport } from 'vite'

const { module } = await runnerImport('/src/media/cli.ts', { configFile: false, logLevel: 'error' })
try {
  await module.main()
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
}
