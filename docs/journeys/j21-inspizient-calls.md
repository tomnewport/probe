# J21: Catching my call on the tannoy (Speed drill)

**Learner:** a singer a few weeks in, on a phone, who wants to be sure they'll hear their call over the noise backstage. Default settings.

**Promise being tested:** Ines's tannoy calls play over backstage noise at a level the learner picks, and they learn to react only to their own call: their name or a group they're in, not a similar name or the other half of the chorus. A mistake shows what was called and what it meant, and their reaction times count on Progress.

**Test:** [`e2e/j21-inspizient-calls.spec.ts`](../../e2e/j21-inspizient-calls.spec.ts). Runs at 390×844 and 1280×800. Speech synthesis is replaced by a stub that records each call and reports its end after half a second, so the test knows which call is playing; whether a call is the learner's is decided from the "Listen for" list on screen. Web Audio is wrapped to count the noise being started.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens Drills and games from Course and taps Play on Inspizient calls | Who they are for this round, the German to listen for, the backstage noise levels (Busy chosen) and Start | #37 |
| 2 | Picks Loud and taps Start | Call 1 of 12 and a large "That's me!" button; the call is spoken and the backstage noise plays | #37 |
| 3 | Taps "That's me!" on the first call that isn't theirs (catching their own calls before it) | "Not your call. Ines called:", the German call and its English meaning, and Continue | #37 |
| 4 | Continues, then taps only for their own calls | Their calls are confirmed with a time, others pass with "Not your call."; the round ends with "Drill complete" and one result line, the wrong tap to go over (every call under "Show all 12 calls"), then Continue to the next step of today's session and a quiet Play again | #37 |
| 5 | Opens Progress from Course | The Speed chart has a series for Inspizient calls | #37 |
