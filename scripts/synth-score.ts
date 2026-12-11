// Render a short MEI excerpt as a practice MP3. Requires ffmpeg; the app ships the result.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { Window } from 'happy-dom'
import { createToolkit } from '../src/score/toolkit.ts'

const [input, output] = process.argv.slice(2)
if (!input || !output) throw new Error('Usage: node scripts/synth-score.ts excerpt.mei excerpt.mp3')

const mei = readFileSync(input, 'utf8')
const toolkit = await createToolkit()
if (!toolkit.loadData(mei)) throw new Error(toolkit.getLog() || 'Could not load MEI')
const map = toolkit.renderToTimemap({}) as { on?: string[] }[]
toolkit.renderToMIDI() // Populates the per-note MIDI values.
const notes = [...new Set(map.flatMap((entry) => entry.on ?? []))].map((id) => ({
  id,
  ...toolkit.getMIDIValuesForElement(id) as { pitch: number; time: number; duration: number },
}))
if (!notes.length || notes.some((n) => !Number.isFinite(n.pitch + n.time + n.duration) || n.duration <= 0)) {
  throw new Error('The score has no playable note events')
}

const xmlWindow = new Window()
const doc = new xmlWindow.DOMParser().parseFromString(mei, 'text/xml') as unknown as Document
const byId = new Map(notes.map((note) => [note.id, note]))
const ties = new Map([...doc.querySelectorAll('tie[startid][endid]')].map((tie) => [
  tie.getAttribute('startid')!.slice(1), tie.getAttribute('endid')!.slice(1),
]))
const continuations = new Set(ties.values())
const dynamics: Record<string, number> = { pp: 0.15, p: 0.22, mp: 0.29, mf: 0.36, f: 0.44, ff: 0.52 }
const levels = [...doc.querySelectorAll('dynam[startid]')].flatMap((marking) => {
  const note = byId.get(marking.getAttribute('startid')!.slice(1))
  const gain = dynamics[marking.textContent?.trim() ?? '']
  return note && gain ? [{ time: note.time, gain }] : []
}).sort((a, b) => a.time - b.time)
await xmlWindow.happyDOM.close()

const sampleRate = 24_000
const leadIn = 0.18
const toSamples = (millis: number) => Math.round(millis * sampleRate / 1000)
const end = Math.max(...notes.map((n) => n.time + n.duration))
const signal = new Float32Array(toSamples(end + 800))
for (const note of notes) {
  if (continuations.has(note.id)) continue
  let last = note
  const joined = new Set([note.id])
  while (ties.has(last.id)) {
    const next = byId.get(ties.get(last.id)!)
    if (!next || joined.has(next.id) || next.pitch !== note.pitch || next.time < last.time) break
    joined.add(next.id)
    last = next
  }

  const offset = toSamples(note.time + leadIn * 1000)
  const length = toSamples(last.time + last.duration - note.time)
  const gain = levels.findLast((level) => level.time <= note.time)?.gain ?? dynamics.mp
  const angular = 2 * Math.PI * 440 * 2 ** ((note.pitch - 69) / 12)
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate
    const envelope = Math.min(1, t / 0.035, (length - i) / (sampleRate * 0.085))
    const phase = angular * t
    // A soft instrument-like tone with a clear pitch and a gentle attack and release.
    const voice = Math.sin(phase) + 0.24 * Math.sin(2 * phase) + 0.09 * Math.sin(3 * phase)
    signal[offset + i] += gain * envelope * voice
  }
}

// Feed raw PCM to ffmpeg so the checked-in audio stays small enough for an offline pack.
const pcm = Buffer.alloc(signal.length * 2)
for (let i = 0; i < signal.length; i++) {
  pcm.writeInt16LE(Math.round(32_767 * Math.max(-1, Math.min(1, signal[i]))), i * 2)
}
const encoded = spawnSync('ffmpeg', [
  '-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', String(sampleRate), '-ac', '1',
  '-i', 'pipe:0', '-codec:a', 'libmp3lame', '-b:a', '48k', output,
], { input: pcm, stdio: ['pipe', 'inherit', 'inherit'] })
if (encoded.error) throw encoded.error
if (encoded.status !== 0) throw new Error('ffmpeg could not encode the excerpt')
console.log(`Rendered ${notes.length} score notes to ${output}`)
