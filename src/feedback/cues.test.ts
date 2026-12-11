import { afterEach, describe, expect, it, vi } from 'vitest'
import { COMPLETE_NOTES, CORRECT_NOTES, cuePlayer, playCue, setCuePlayer, WRONG_NOTES } from './cues'

afterEach(() => setCuePlayer(null))

describe('answer cues', () => {
  it('plays each cue as a short run of notes through the sound helper', () => {
    const sound = vi.fn()
    const later: [() => void, number][] = []
    const play = cuePlayer({ sound }, (fn, ms) => later.push([fn, ms]))
    play('correct')
    expect(sound).toHaveBeenCalledTimes(1)
    expect(later.map(([, ms]) => ms)).toEqual([CORRECT_NOTES[1].at])
    later.forEach(([fn]) => fn())
    expect(sound.mock.calls.map(([t]) => t.frequencies[0])).toEqual(CORRECT_NOTES.map((n) => n.frequencies[0]))
    expect(sound.mock.calls[0][0]).not.toHaveProperty('at')
  })

  it('has a falling wrong cue and a rising fanfare', () => {
    expect(WRONG_NOTES[1].frequencies[0]).toBeLessThan(WRONG_NOTES[0].frequencies[0])
    expect(COMPLETE_NOTES.map((n) => n.at)).toEqual([...COMPLETE_NOTES.map((n) => n.at)].sort((a, b) => a - b))
  })

  it('playCue is silent until a player is connected, and never throws', () => {
    expect(() => playCue('wrong')).not.toThrow()
    const player = vi.fn(() => {
      throw new Error('no audio')
    })
    setCuePlayer(player)
    expect(() => playCue('complete')).not.toThrow()
    expect(player).toHaveBeenCalledWith('complete')
  })
})
