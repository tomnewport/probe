# J13: Sending feedback from a lesson

**Learner:** a singer partway through a lesson who spots something worth reporting: a mistake in the German, a bug, something confusing. Default settings, a fresh device.

**Promise being tested:** from any screen, the learner can send general feedback or feedback about a part of the screen they tap, choose its type, write it, review the public draft and open it in GitHub for submission. Probe keeps a copy of the title and description if GitHub drops the fields or the draft is too long to prefill. Offline, the draft stays available.

**Test:** [`e2e/j13-feedback.spec.ts`](../../e2e/j13-feedback.spec.ts). Runs at 390×844 and 1280×800. GitHub itself is never loaded: the test checks the link the app would open.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens the app for the first time | No first-run notice in the way; Feedback is a speech-bubble button in the header, just before the ⋯ menu | #85; redesign proposal A |
| 2 | Starts "Markings in the score", presses Feedback in the header, chooses General feedback and "A mistake in the language", tries to continue with no text, then writes some | A dialog that asks general or on-screen, then the six types, then a text box that won't continue empty | #85 |
| 3 | Continues to the preview and presses "Open GitHub draft" | A preview of the public draft, with readable diagnostics in an expandable section, a note about the GitHub account, then a prefilled GitHub new issue link with the "A mistake in the language" template. On return, the learner can copy the exact title and description | #85 |
| 4 | Presses Feedback in the header, chooses "About something on screen" and taps the "zurückhaltend" marking | A bar saying to tap the part of the screen; the tap selects the marking without opening its card, and asks to confirm it; the preview names the selected element | #85 |
| 5 | Goes offline and presses "Open GitHub draft" | It says they're offline and keeps the feedback; back online, the same draft opens on GitHub | #85 |
| 6 | Sends a draft that exceeds the URL limit, then copies the description with clipboard access denied | A prefilled title and readable excerpt, with the full description selected for manual copying | #85 |
| 7 | Pastes a draft link into the diagnostics decoder | The original app context and diagnostics from the compressed code | #85 |
