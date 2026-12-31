# Decision labels

Write a decision as one short sentence that holds the whole rule, conditions and exceptions included: the starting context prints only that sentence. Why it was chosen goes on `reason:` lines and what was turned down on `rejected: <option, why>` lines, each a further stdin line of `add decision`; `show D<n>` prints them.

The starting context prints every unlabeled decision for every role in every slice. A label is what leaves a decision out where it no longer applies, so a wrong one hides a choice that still holds.

- The new decision takes the place of an earlier one, and nothing of the earlier one still holds → `--replaces D<n>`. Part of it still holds → no label.
- It matters to one slice of a large task and nowhere else → `--slice S<n>`; the slice must be in the task file already. It matters to more than one slice, or you are unsure → no label.
- Both flags → it replaces the earlier decision in that slice only.
- It is a one-time step, an action that means nothing once it is done, such as "go back to Test" or "raise the fix-round limit to 5" → `--once`. It also says how the code or a later stage has to be, or you are unsure → no label. The starting context then lists only its id: for helpers at once, for the main thread as soon as the next stage or review round begins, so take the step before that.

The state tool crosses the replaced decision out (❌) once it applies nowhere: replaced without `--slice`, or in the one slice its own label names. A decision that is already crossed out cannot be replaced again: replace the one its line names.

`node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" add decision` takes the flags when you record it; `edit D<n> --slice S<n> --replaces D<m> </dev/null`, with one flag or both, or `edit D<n> --once </dev/null` labels a recorded one.

`--tag agent-decided` records a choice you made without asking the user. In any stage, use it only for a small detail that follows from the goal, an earlier decision or the code. Anything that changes what users see, a name others use or the scope is asked, and so is anything you are unsure about: the tag never replaces a question or Plan's low-impact batch.

A decision about a review finding, a deviation or a test gap also names who raised it, for its origin label: `--from Reviewer`, `--from Implementer` or `--from Tester`, with `--round '<round>'` for a review before the last one.
