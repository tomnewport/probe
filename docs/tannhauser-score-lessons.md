# Tannhäuser score lessons

The uploaded [IMSLP score #515489](https://imslp.org/wiki/Tannh%C3%A4user%2C_WWV_70_(Wagner%2C_Richard)) is the 415-page scan of the Dresden version, edited by Felix Mottl, C. F. Peters plate 10352, later reprinted by Dover. The scan starts at printed page 5. The PDF page numbers below count from 1. Keep the version and page numbers attached to each excerpt because other editions and the Paris version can differ.

| Passage | PDF pages / printed pages | Exercise |
| --- | --- | --- |
| Overture, opening pilgrims’ theme | PDF 1 / p. 5 | Read **Nicht schleppend, gehende Bewegung** and **sehr gehalten**. Keep the motion of the opening while sustaining the notes. Transcribe the pickup and opening phrase in concert pitch for comparison with the returning pilgrims. |
| Act II, Elisabeth: **Dich, teure Halle** | PDF 154–155 / pp. 158–159 | Find the soprano’s entrance and start again from **Dich, teure Halle** or the later **Da Er aus dir geschieden** cue. Discuss what the printed **Alles streng im Takt** asks the singer to do. |
| Act III, older pilgrims: **Beglückt darf nun dich, o Heimat** | PDF 343–344 / pp. 347–348 | Find the choir’s entrance under **Andante maestoso**. Compare the opening shape with the overture, then cue a restart by sung word. Use a short reduction so the choral line is clear on a phone. |
| Act III, Scene II, Wolfram: **O du mein holder Abendstern** | PDF 360–361 / pp. 364–365 | Read **p**, the diminuendo and **pp** across the first two sung lines. Locate **Abendstern** on the score or tap it as a word cue in Find the place. This is the pilot already in the Wagner track. |

The [Bayreuth Festspiele synopsis](https://www.bayreuther-festspiele.de/fsdb/inszenierungen/tannhaeuser/2023/) gives the dramatic context. The score determines all page references and the spelling of performance directions.

## Pilot: Evening Star

The MEI is a manual transcription of Wolfram’s first eight sung bars in the 6/8 section. Bar numbers **5–12** count locally from the meter change, including the four preceding accompaniment bars. The baritone line is in concert pitch, with its source text and dynamics. The playback is a synthesised practice melody. The harp and other orchestra parts are outside this excerpt.

Run these from the repository root to regenerate the checked-in assets. The audio command uses ffmpeg with libmp3lame. Regular production builds use the committed MP3.

```sh
npm run engrave
node scripts/synth-score.ts content/scores/tannhauser-abendstern/excerpt.mei content/audio/wagner/abendstern.mp3
```

Open **Syllabus → Wagner → Evening Star: Read the dynamics**. The media controls play the line, the score marks open German practice cards, and **Add to review** schedules the vocabulary. The clip is included in the Wagner audio pack.
