// Runs the TypeScript TTS generator (src/tts/cli.ts) through Vite's module runner. See README "Generated audio".
import { runnerImport } from 'vite'

const { module } = await runnerImport('/src/tts/cli.ts', { configFile: false, logLevel: 'error' })
try {
  await module.main(process.argv.slice(2))
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
}
