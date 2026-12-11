# J4: Finishing a module

A singer has completed all but the final lesson of Ankommen. They finish the listening lesson, receive their module picture, then return to their collection without a connection.

1. Finish the final lesson of Ankommen. The checkpoint shows **Picture unlocked**, Ankommen's Karl reward picture, a link to the picture collection, and Continue for the next step of today's session. (#59, #57)
2. Open **View your pictures**. Progress shows Ankommen's earned picture; incomplete modules have locked placeholders and do not download pictures. (#59)
3. Reload Progress offline. The earned picture still loads from its existing runtime cache, and its unlocked state remains saved. The Syllabus shows Ankommen's 8 of 8 lessons completed. (#59, #108, #19)

Test: `e2e/j4-module-picture.spec.ts`, at phone and desktop sizes. The earlier lesson completions are seeded; the final lesson is played through its normal questions. Screenshots cover the unlock card and the Progress collection. Unit tests also cover replaying the last lesson, persistence through export/import and content additions, and unavailable images.
