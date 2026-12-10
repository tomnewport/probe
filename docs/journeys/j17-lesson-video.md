# J17: A character video in a lesson

**Learner:** a singer working through the Probe track, on a phone or laptop. Default settings, a fresh device.

**Promise being tested:** a lesson can place one of the cast's square videos among its steps (#136). The video plays with its assigned voices and caption, its two questions are asked one at a time with no clock, the learner sees which answers were right, and the lesson goes on. Answers are kept: coming back to the unfinished lesson, offline, replays the downloaded video without asking again.

**Test:** [`e2e/j17-lesson-video.spec.ts`](../../e2e/j17-lesson-video.spec.ts). Runs at 390×844 and 1280×800.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens "The director's words" (Probe track) | A "Character video" step before the exercises: @nico's square post with its German caption | #136 |
| 2 | Plays the video and answers both questions | One question at a time, no countdown ("Take your time"), the video's controls still there for a replay | #136 |
| 3 | Gets one wrong, presses Continue | "1 of 2 right.", the right answer to the missed question, "Available offline"; then the lesson's first flashcard | #136 |
| 4 | Leaves for the track, goes offline and continues the lesson | The downloaded video replays, with "You've answered this video's questions" and Continue instead of the questions; Continue goes on to the flashcards | #136 |

Completing the lesson with a video placed after the exercises, the checkpoint counting video answers, and video answers staying out of review scheduling are covered by unit tests (`src/learn/lesson-videos.test.ts`).
