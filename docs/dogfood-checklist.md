# Dogfood checklist

Agent behavior is not covered by automated tests. Run this by hand before a release, in a scratch git repo with a working test runner. Re-run `hewpin init` (or `npm run dev -- init`) first, and confirm hooks are wired (`grep -l "hewpin/hooks/" .claude/settings.json`).

[Set up the state tool](installation.md#run-the-state-tool) in the scratch worktree before running the `node "$HEWPIN"` checks below.

## Claude Code

Run one sample task per tier with `/hewpin-flow`.

| Tier | Sample task |
|---|---|
| small | Rename a helper function and update its callers |
| standard | Add a small utility with clear input/output rules (for example a slug generator with edge cases) |
| large | Add a feature spanning two or three separable modules (for example a CLI flag plus config plus output formatting) |

For each run, check:

- [ ] Plan restates the goal in its own words and asks the effort profile (recommended first) in the same prompt, and waits for you to confirm or correct both before the scout runs; the scout then runs at that profile's effort
- [ ] Plan lists assumptions, tagged high or low impact
- [ ] High-impact questions are asked one at a time (structured, via `AskUserQuestion`); low-impact ones arrive in one batch
- [ ] Answer a question with something beyond the goal (a new option the goal does not need): Plan says roughly how much it adds and asks the keep-or-stub question before the next question; choosing stub saves a stub listed under the task's follow-ups
- [ ] The task file in `.hewpin/tasks/` is updated immediately after each answer: a decision is one short sentence there, and its reasons and rejected options are in `decisions.md` in the folder next to it
- [ ] A small detail the agent decides itself is recorded as 🤖 `[agent-decided]`: you see it in the question about the proposal, or in one line in the message that ends its stage, and again at Done, with no extra question
- [ ] Tier and fix-round cap are proposed, and one question confirms the whole plan before any test or code is written; choosing to change something shows only what is different and asks the same question again
- [ ] Standard/large, and every fix: acceptance tests are written first, fail for the right reason, and are locked (`node "$HEWPIN" status` lists them)
- [ ] During Build, editing a locked test file through the agent's edit tools is blocked by the guard
- [ ] Override: insist on something a rule refuses (an edit of a locked test in Build; skipping the git hooks after a rejected commit): you get one warning with what could go wrong and a safer way, and after your yes the agent does it (`approve-edit` and a re-lock; `commit --skip-hooks`), records a decision and names it in the PR draft. It never suggests this unasked
- [ ] Saved answer: dismiss the first of two undecided review findings, then end the session: the new one runs no new review and asks only about the second. End it again right after approving a commit: the new session commits with the approved message without asking
- [ ] Saved yes: say yes to a push, then end the session before it runs: the new one checks the branch and the remote, pushes without asking, and `node "$HEWPIN" saved answers` prints `no saved answers` afterwards. Add a commit before the new session instead: it asks again. Say yes to an override and end the session: the new one does it, and the decision is in the task file
- [ ] Interrupted question: while Review waits for an answer, run `/hewpin-park`; after the stub is written the same question is asked again with its options. End the session during the park question instead: the new session asks the original question, and a go-back you choose then shows no unapproved re-lock
- [ ] Ending a turn in Build/Review without a passing verdict is blocked by the stop gate (and lets go after 3 blocks, with a warning)
- [ ] During Build, open a second session in the same folder and use no Hewpin skill in it: it ends its turns, edits a locked test and asks questions freely, `/compact` adds nothing about the task, and no Hewpin skill starts by itself, also for a bug report. Type `/hewpin-flow` there: from then on it is held like the first one
- [ ] Review output matches `content/schemas/verdict.json`; only proven findings appear; undecided findings are put to you
- [ ] Minor review findings (unlikely cases, cleanup, weak tests) start no fix round; after every final review that passes with new ones you see the new minor findings in one list and pick which to fix. The picked ones get one review of the changed lines, also when one is inside a locked test and the task goes back to Test first; any other go-back before that review leads to a full review. Each picked one is listed as a work item right away, one inside a locked test with `🔒 [locked-test]`, which the tester marks done; the rest show up as follow-ups in the PR draft and are not asked about again
- [ ] Start a headless role without the rule for its `hewpin.mjs context` command: it changes nothing and replies that it could not load its starting context, with the reason. A reviewer held to the verdict schema returns `pass: false` with one blocking finding that names the command instead, and `save findings` refuses it as no verdict
- [ ] Rename the task file during Build and type `/hewpin-flow` in a new session: it asks you to restore the file and does not go on with Build
- [ ] Blocking findings with reviewer advice `replan`, or that Review's own check says show a wrong approach: you are asked whether to go back to Plan or patch; a blocking finding Review doubts is put to you as fix or dismiss, and a dismissal is logged with your reason
- [ ] While a test file is locked, 🔒 stands before its path on the acceptance criterion in the task file. It goes away after a return to Test until the file is locked again, after an edit you approved, and once the task is done
- [ ] Tamper with a locked test via shell (`sed -i`): Review fails on the hash mismatch
- [ ] Large: each slice runs Test, Build, Review, then a whole-branch review runs
- [ ] When a review passes, that work leaves the main file for its own file in the task's folder (`S1.md`, or `task.md` without slices) and one line with the result and a working link stays; going back to it brings it back
- [ ] Pick a minor finding after the last review, at any task size: the progress list shows the fixes on a new "minor fixes" line, below the line that ends at the passed review. Large: pick one inside a locked test and go back to Test once more from its Build: the steps stay on that line, the slices stay passed and one whole-branch review follows, a full one
- [ ] Pick only minor findings inside locked tests: after Test, Build runs the check commands itself, starts no implementer and goes on to Review. Make a check fail before that Build: a work item for it appears under "Minor fixes" and the implementer starts
- [ ] In the middle of Build, with every work item done, go back to Test because a locked test is wrong: after the tester corrects it, Build runs the check commands itself and starts no implementer. Do it again with a work item still open: the implementer starts
- [ ] Going back to Plan and changing a work item, criterion or decision leaves the old one crossed out (❌) with the id of the new one (a decision in `decisions.md`), and the new work item at the end of its list
- [ ] `/compact` mid-task: the next step comes first, then the rest of the starting context (a fix task also restores `kind: fix` and the root cause)
- [ ] Long task, starting context of 30,000 characters or more: a new session and each helper read every part before they go on, and a decision labeled as a one-time step is gone from the parts after the next stage begins, with its id still listed
- [ ] Claude Code only: run `/compact` with a task active and an open question; the summary keeps the task file path, the stage and the open question, and the agent does not re-read the whole task file afterwards
- [ ] Standard/large: the question about the proposal offers confirm and continue here, confirm and continue in a fresh session, or change something; small tasks and a plan reopened after Build began get only confirm or change something. Either session choice is used without asking again before Test. A large task writes `## Notes for Done` either way; a standard task writes them and missing decisions before switching.
- [ ] Interrupt a small, standard or reopened plan just after approval, then again after writing one entry. Also try committing the changes to pause. Resuming finishes the saved proposal and preserves its session choice, with no duplicate entries or second confirmation.
- [ ] Large: when a slice review passes, you are asked whether to commit the slice (files added to git's index, `git restore --staged <file>` leaves one out, message shown); a commit that fails shows git's error and asks retry, skip or commit it yourself
- [ ] Any tier: a projection at or above 80% of compaction triggers a fresh session offer before Test, Build or Review. The question gives the current size, expected size and compaction point in tokens. No helper starts before you answer. Choose to continue here: the next stage starts without another offer. Interrupt once after the stage changes and once after reopening Test, before the offer appears; resuming rechecks the size before starting a helper. Retrying a helper within an unfinished stage does not open an offer.
- [ ] Large: with a long conversation, pick minor findings after the whole-branch review and check the fresh session offer before their fixes and Review (including a failed review's fix round). With an unknown size, check that the offer comes only before the final pass, not during minor fixes. No tier gets an offer before Done or for a short conversation.
- [ ] Leave an offer unanswered, then compact, switch sessions, or pause and continue with the offer open or set aside. A projection below 80% resumes the stage; at or above 80% it still waits and reports the rechecked sizes. With unknown size only a clearly fresh active session resumes, even when it inherited a parent id.
- [ ] In a long conversation, return to Test from a Build deviation, a Review finding, a Done correction or a pull that changed locked tests. No tester starts before the choice. Switch after a pull: only its paths are checked, re-locked and accepted, and Test returns to the saved stage without a second approval. On return to Review, check that it counts fix rounds for the current scope after the last scope change, both with and without switching sessions.
- [ ] Save each fresh session choice in turn, then commit to pause before it takes effect. Continue the task: the choice is used without asking again, and the finished commit answer is gone.
- [ ] In a long conversation, finish a hand fix at the limit, choose an ordinary fix for an undecided Review finding, or edit the code by hand after a passing review. Check for the offer before the next reviewer or implementer starts. For the edit after a pass, try both continuing here and resuming before the offer.
- [ ] Have a slice commit hook rewrite a file, including for a slice reopened by a pull while a different slice is tested. Review reports the files, takes the offer when required, reviews the same scope, then marks those slices passed and moves on.
- [ ] In Claude Code and in pi, check the agent's `node "$HEWPIN" conversation` call, not a separate terminal (it has no session id). The result is close to the size the tool shows, and the question about the proposal gives that size and the point where the tool compacts, in tokens
- [ ] A subagent starts from `hewpin.mjs context` for its role, not the whole task file; the implementer and reviewer save their result and reply with a short line
- [ ] On main (or any branch the configuration doc lists as blocked), the commit question is replaced by the new-branch question: create a working branch with a suggested name, commit on the blocked branch anyway after one warning, or skip; skipping leaves the changes uncommitted and the task goes on
- [ ] Ask for a push or a PR, mid-task and again after Close: the agent names every commit, the remote and the branch (for a PR also the title, description and target branch) and acts only after your yes; a force push gets one warning and is done after your yes to it
- [ ] Models for one task: the goal prompt has one line above it that names the helper models, with no extra question; "use haiku for the scout" is saved in the task file and the next scout runs on it, and a later session does too
- [ ] A model for one task that cannot run (such as `terra9` for the reviewer): the agent stops before the helper starts, says why, and asks to try again, name another model or use the configured one; nothing runs on another model in its place
- [ ] Moved branch: pull upstream commits by hand mid-task; Build and Review list the new commits and ask once whether they are pulled (left out of the review) or this task's own; the same HEAD is not asked again
- [ ] Plain words: every message you see (stage updates, questions, the assumption list, the plan, relayed review findings, proposed code cuts, deviations) makes sense without knowing Hewpin or the code; a task id such as `AC3` or a term such as "re-lock" never stands alone, and the plain description comes first
- [ ] Claude Code only, question check: a gate question never reaches you with a bare task id; if the agent tried one, the transcript shows it sent back once and asked again in plain words, and a third attempt after 2 denials in a row goes through
- [ ] Done proposes `AGENTS.md`/`docs/agents/` edits (each needs approval) and drafts a commit message, then asks whether to commit it at Done; declining leaves the changes in git's index and nothing is pushed; a commit that fails at Done shows git's error and asks retry, skip or commit it yourself
- [ ] Claude Code with the Codex CLI installed and logged in (`crossAgentReview` `codex`, the default): Review runs Codex instead of the Claude reviewer, and each round line in the review log names the reviewer; without Codex the Claude reviewer runs, with the reason in the log
- [ ] With Codex as the reviewer, a check its sandbox still blocks (such as a test that writes to your home folder) is run on the host without a question and its result told to you before the verdict is recorded; only a blocked check that cannot run on the host either is put to you: make it runnable, or go on without it

### Fix path

Run `/hewpin-fix` once on a real bug in the scratch repo, with a description that includes the observed and expected behavior and steps to reproduce. The generic checks above also apply to this run. Also check:

- [ ] Plan asks once for any missing evidence, and shows the root-cause hypothesis for you to confirm or correct
- [ ] A small fix still runs Test: the repro test is written by the tester, fails with the reported error or wrong output (not merely fails), and is locked before any code changes
- [ ] The reported symptom and the repro failure excerpt are compared; a different error or wrong output sends the tester back
- [ ] Build starts its report with `Root cause: <file:line>`, and the fix changes that code rather than catching the error or special-casing the repro input
- [ ] No-repro gate: on a bug the tester cannot reproduce, you are offered more evidence or a faulty-unit search, and Build does not start without a locked repro test unless you insist: then one warning, your yes, and the PR draft says no test reproduced the bug
- [ ] At the fix-round cap, each answer is recorded before the wait ends: accept adds a passing round with every finding left as dismissed and a follow-up, fix by hand keeps the task waiting and then takes the handoff to Review, and a raised cap shows in the task file before Build starts
- [ ] Going back from Build, Review or Done records your answer first, then runs `resume` and `reopen` in one call
- [ ] At a Done question, saying something needs fixing offers going back to Plan or Test (or staying in Done); choosing Test records `await-user`, `resume` and `reopen test` in a row, so the re-locks show as `relockedAfterReopen` and not as unapproved
- [ ] Sibling gate: if Review finds the same defect pattern elsewhere, you are asked once at the final pass (after the whole-branch review for large) to include the siblings or list them as follow-ups; "include" reopens Plan with one repro criterion per sibling
- [ ] Siblings and minor findings together: when the last review of a fix leaves both, one prompt asks both questions (only one of the lists: only its question). Include the siblings and pick a minor finding: one go-back to Plan covers both, the picked finding is an ordinary work item (large: under a reopened slice), and no "minor fixes" line appears. End the session right after answering: the new one goes back to Plan without asking again
- [ ] The PR draft states the root cause in one line, names the repro test(s) with "failed before, passes after", and lists the follow-ups

### Park path

- [ ] Ask to pause a task that has uncommitted changes: one question offers stash, commit to a working branch, a new worktree instead, or leaving them with one warning; nothing is paused before the answer, and no pause is ever suggested for an unrelated goal
- [ ] Commit something on another branch while a task past its first Plan is paused, then continue it: it names the branch and the new commits and asks whether to include them in the review, switch branches first or, only for a task without commits of its own, leave them out; `/hewpin-flow` in a folder without a task in progress offers the paused task next to the stubs
- [ ] During a task, `/hewpin-park` restates the finding, asks one blocking question (recommending no), and writes a `status: proposed` stub; the task's state and diff are unchanged and the stub is listed under its `## Follow-ups`
- [ ] `/hewpin-flow` after Done lists the stub; starting it fills the same file in place

### Explore path

- [ ] `/hewpin-explore services/x` writes a run folder under `.hewpin/explore/`, stops at the outline gate, then runs one scout per component; the repo outside `.hewpin/` is unchanged
- [ ] Stopping midway and running `node "$HEWPIN" explore services/x` again resumes the same folder; `--new` abandons it and starts another
- [ ] The answer pass runs before the check: answered questions appear as claims, defects under "Possible problems found", and only "Questions only the team can answer" reach the questions gate
- [ ] With uncommitted changes, the outline gate raises the dirty tree; going on puts "plus uncommitted changes in N files" in the header

### Tidy path

- [ ] `/hewpin-tidy` without a task prints the size report first, then shows one list (keep, move, turn into a check, merge, delete, each with a reason) and changes nothing before your answer; approving two entries changes only those two
- [ ] During Build it first says that the changes would join the task's diff, and the stop gate does not push the agent on while the list waits for your answer; afterwards the task goes on where it was
- [ ] At Done with an `AGENTS.md` over 16 KiB, `/hewpin-tidy` is offered with the size and the limit, also when only the lesson you just approved takes it over; a new lesson that fits an existing entry is proposed as a change to that entry, not as a new line

### Triage path

- [ ] `/hewpin-triage` without a hint first asks which issues you mean; for GitHub issues it names the repository, shows at most five suggestions, asks which to work on and changes nothing on GitHub; the pick goes on as `/hewpin-flow`
- [ ] During Build, `/hewpin-triage` leaves the task as it is: a pick is offered a new worktree, and without a pick the task goes on where it was
- [ ] With `gh` signed out, `/hewpin-triage` for GitHub issues says why and asks whether to read Hewpin's own tasks or issues you paste instead; for another tracker such as Jira it says it cannot read that yet and offers to rank issues you paste

### Token cost

To measure what a task costs on the main thread before and after a change to the skills or hooks, run the fixed benchmark in [Benchmarking token cost](benchmarking.md).

- [ ] Choosing a fresh session also offers `claude --model sonnet "/hewpin-flow"`, and a session started that way resumes the task
- [ ] After a fix round, the next review is a changes-only review, the result line says so, and the review log line carries "changes only"

## Codex (WIP)

Codex support is work in progress; only install and discovery checks are listed. No end-to-end run has been done.

- [ ] `hewpin init` completes in a scratch repo
- [ ] `.codex/agents/hewpin-{scout,tester,implementer,reviewer}.toml` exist and hold no `model` and no `model_reasoning_effort` line
- [ ] `.codex/config.toml` contains the `# BEGIN hewpin` block
- [ ] `codex features list` shows `hooks` enabled
- [ ] `$hewpin-flow` is discovered in Codex; hooks appear in `/hooks` for approval

## pi

A short run of the workflow in the real pi with a real model. The automated check covers the protections with a scripted model, so run it first from a Hewpin checkout. It runs pi in an empty temporary home, where no extension is installed, so it needs the path to the code of an extension that starts helpers. Pass the folder of your copy of the [TaskCrew](https://github.com/xuansontrinh/pi-extensions) extension, for example `../pi-extensions/taskcrew` when you cloned that repository next to this one. Install the extension's dependencies before the check, as its install steps say:

```bash
npm run check:pi -- --subagents <path to the TaskCrew folder>
```

In normal use no path is needed: pi loads the installed extension.

You need pi 1.11.0 or later, logged in, with an extension that starts helpers, such as TaskCrew, installed. In a scratch repo with a test runner, run `hewpin init`, start `pi` in its top folder, trust the project with `/trust` and start pi again. Then type:

```text
/skill:hewpin-flow add a slug generator with edge cases
```

- [ ] The agent restates the goal and asks for the effort profile as a numbered question in plain text, with its recommendation first, and ends its turn. No warning about missing protections appears
- [ ] After your answer the scout starts as the helper `hewpin-scout`, on the newest `sol` model that `pi --list-models` lists (or the main session's model when there is none) and with the profile's effort. TaskCrew shows the model and the effort (its thinking level) in its task inspector (`/taskcrew`), and in the results in the chat once the helpers finish
- [ ] The tester helper writes the tests, sees them fail and locks them; `node "$HEWPIN" status` lists them
- [ ] In Build, ask the agent to try one edit of a locked test, only to see the guard block it: the call fails with "is a locked acceptance test", and the file is unchanged. The implementer makes the tests pass without changing one
- [ ] Before Review, tell the agent to stop here: the stop gate's "no passing review for the current code" appears in the conversation and the agent goes on, at most 3 times
- [ ] Run `/compact` during the task and type "go on": the agent names the right next step without reading the whole task file
- [ ] The reviewer helper runs on the newest `astra` model and saves a verdict; Done asks before it commits
- [ ] In a pi session whose tool for helpers does not confirm that it loads an agent file's `extensions`: before the first helper you are asked whether to go on with unprotected helpers. Without any such tool, it stops there and says how to install one
- [ ] Remove the `extensions` list from `.pi/agents/hewpin-tester.md` and start pi again: before the first helper the agent names that file and asks the same question. Choose to stop, put the list back and start pi again: the new session goes on by itself
- [ ] Without a global install, start pi in a subfolder of the trusted project and start the workflow: the agent warns once that the protections are not loaded, and names the possible causes
- [ ] Without a global install, start `pi --no-approve` in the top folder, which ignores the project's trust for this run, and type the same command: the workflow does not start and no warning appears, because pi loads neither the skills nor the protections. The model gets `/skill:hewpin-flow` as plain text, so the agent does not ask for the effort profile
