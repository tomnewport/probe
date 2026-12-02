# Pilot 01 — Nico and Mira

[Watch/download the finished square pilot](video.mp4)

**User verdict:** “that video is spot on” (2 December 2026). This approves the visual/motion direction for the remaining batch. The exported file retains the original assigned GCP voices.

- 960 × 960, about 11.04 seconds; H.264 video, AAC mono 24 kHz audio.
- Final optimized file: approximately 1.03 MB.
- Username: @nico
- Caption: Große Gefühle brauchen Platz. 🎭 #SzenischeProbe
- This is a candid staging rehearsal. End before Mira moves.
- Full authoring record and both questions: [../pilot-01.json](../pilot-01.json).
- [Audio](audio/dialogue.mp3), [timing](audio/timing.json), [production](production.json), [exact generation prompts](prompts.json).

## Dialogue and timing

| Speaker | German | Start | End |
| --- | --- | --- | --- |
| Nico / Puck | Mira, nach links hinten, bitte. | 0.35 s | 2.91 s |
| Mira / Aoede | Vom Publikum aus? | 3.21 s | 4.97 s |
| Nico / Puck | Nein, von Ihnen aus. Ben braucht den Weg zur Tür frei. | 5.27 s | 9.75 s |

Question 1 asks where Mira moves from her perspective: back left. Question 2 asks why: to clear Ben’s entrance. The answer key is for authoring; learners do not receive it after a miss.

## Recoverable media tasks

- Composed opening image: a352a05a-9a66-4d11-bd24-583b6f76b42e
- Rendered video: 71253ae0-9507-4b5b-93a2-3b5598a449e2
- Successful audio workflow: https://github.com/tomnewport/probe/actions/runs/46783966242
- Character sources were pinned at 740192811c23c41d43eb6804ebe916f2278d135b.
- Supplied master MP3 was pinned at 7c484f1619f737f421b5f31cb54fa052e54023bd.

Retrieve the tasks through the connected Runway tool to get fresh URLs. Do not preserve expiring signed media URLs in repository docs.

## Checks completed

Speaker/voice mappings were validated before synthesis; all three GCP calls succeeded. WAV sample format and timeline were checked. Final dimensions/codecs/duration were checked with ffprobe. Sampled frames show the intended Nico → Mira → Nico speaking order, stable identities, stage and props. The user reviewed and approved the rendered video. Precise phoneme alignment and native-speaker linguistic review were not separately certified.
