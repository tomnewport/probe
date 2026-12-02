// Writes the web-sized character images (src/characters/cli.ts) through Vite's module runner. See README "Character images".
import { runnerImport } from 'vite'

const { module } = await runnerImport('/src/characters/cli.ts', { configFile: false, logLevel: 'error' })
try {
  await module.main()
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
}
