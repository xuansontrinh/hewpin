# Hewpin instruction files

How to keep the files that tell agents how to work in a repository (`AGENTS.md`, `CLAUDE.md` and the docs they link) short and current. A tool loads the main ones in every session, and agents act on what they say, so an entry nobody needs costs more than its text.

## Four questions

Ask them in this order for each entry, new or old. The first yes decides:

1. Can an agent see it in the code, the config, the contract (spec, schema) or other docs? → leave it out, or link instead of restating it.
2. Must it hold every time, and can a tool check it? → propose a test, a lint rule or a hook; the entry goes once that check exists.
3. Does it matter only in one area or situation, or need more than about three lines? → `docs/agents/<topic>.md` (the folder is `config.docsDir`), plus one line in `AGENTS.md`: "Read `docs/agents/<topic>.md` when <situation>." Not an `@` import: that loads at the start too.
4. Otherwise → one short entry in `AGENTS.md`: a rule or concept, not a file path, with the reason when it is not obvious.

## A new lesson

- Take a lesson only from a mistake that cost real work or was corrected before. Saved notes are candidates and meet the same bar.
- Compare it with what the files already say and take the best fit: extend an entry that covers part of it, replace one it makes wrong, put it in the doc for its topic, or add a new line.

## A cleanup

- Every entry gets one outcome with its reason: keep, move to the doc for its topic, turn into a check, merge with an entry that says the same, or delete. An entry that is partly out of date is kept with a correction.
- Judge an entry by its use, not its length: a shorter file that loses a needed rule is a loss.
- Change single entries, and never rewrite the whole file: details get lost in a rewrite. Text that moves stays word for word.
- Change an entry only after the user approved that change.
- In a repository whose instruction files Hewpin did not write, it only offers a cleanup, and starts one when the user says yes or runs `/hewpin-tidy`. When you cannot tell who wrote them, only offer it too.
