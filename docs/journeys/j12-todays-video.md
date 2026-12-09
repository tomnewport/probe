# J12: Today's video

**Learner:** a singer who has just installed Probe (a fresh profile), on a phone. Default settings.

**Promise being tested:** a cast video is part of the day's practice, not a minigame to find. Today offers one square video a day, played in its card with two timed listening questions; getting both right likes it, and liked videos can be rewatched any time, offline too. The next day brings a different video.

**Test:** [`e2e/j12-todays-video.spec.ts`](../../e2e/j12-todays-video.spec.ts). Runs at 390×844 and 1280×800. The clock is fixed on a day whose pick, for a fresh profile, is the pilot post by @nico (found with the app's own date-seeded pick), then moved on a day. Answers come from the authored key in [`docs/feed/posts-001-020.json`](../feed/posts-001-020.json). It replaces the old video feed minigame test.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens Today | Straight after the Learn card, a Video card fronted by @nico (the post's own avatar and handle), the square post with a Watch button, and its German caption | #161 |
| 2 | Watches it and answers its two questions right | The video plays in the card; then one question at a time, each with an 8-second timer, never showing the right answer | #161, player #135 ✅ |
| 3 | Sees the result and taps Liked videos | "Liked!" on the card. The Liked videos screen (`#/videos`) lists the post, which replays without questions or a score | #161 |
| 4 | Loses signal, reloads Liked videos and replays the post, then goes to Today | The liked post still plays from the device; leaving the screen stops it, and Today still shows "Liked!" | #161, offline video #135 ✅ |
| 5 | Comes back the next day | The Video card offers a different post | #161 |
