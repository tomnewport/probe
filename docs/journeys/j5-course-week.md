# J5: A course week, with days skipped

**Learner:** a singer a few days into the course, on a phone, who practises most days but not every day. Default settings (30 minutes a day).

**Promise being tested:** the Course tab shows a plan for the next five days that follows the rotating daily goals, shows what was done on recent days, and quietly re-plans when a day is skipped or a goal isn't finished, with nothing marked as missed. All of it offline once loaded.

**Test:** [`e2e/j5-course-week.spec.ts`](../../e2e/j5-course-week.spec.ts). Runs at 390×844 and 1280×800. The clock is fixed and moved on a day at a time, starting on Tuesday 1 Dec 2026 (a lessons day). Lessons are J1's job, so the learner's practice is written straight to their IndexedDB records (a completed lesson and its answers), as the lesson player would.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens the app for the first time and opens Course | The 5-day plan (folded under "5-day plan"): Today, Tomorrow and the next three days by date, and no further. Lessons days (the first lessons in course order) alternate with listening days | #84, #21 ✅ |
| 2 | Finishes the first lesson and looks at the plan again | Today's row says what was done so far and plans what's left of the day's minutes, starting at the next lesson | #84 |
| 3 | Comes back the next day | Yesterday is shown as a retro of what was done, and the plan still runs from today to five days ahead | #84 |
| 4 | Skips three days, then comes back | The practised day keeps its retro; the skipped days aren't shown. The plan picks up at the next lesson, with nothing marked missed or behind | #84 |
| 5 | Loses signal and reopens the app | The plan still loads from the cache | #84 |

Not covered yet: reviews building up over the week (the stub's original scope). It needs a step once reviews are forecast per day.
