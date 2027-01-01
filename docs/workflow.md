# Workflow in detail

Try `/hewpin-flow Add multiline chat` for a new feature, or `/hewpin-fix Enter sends a draft instead of inserting a newline` for a bug. Already started? Run `/hewpin-flow` without a goal in the same worktree to [pick up where you left off](#taking-a-fresh-session-at-a-safe-point).

These examples use Claude Code. In pi use `/skill:hewpin-flow`; in Codex (work in progress) use `$hewpin-flow`. See the [five stages in brief](../README.md#how-it-works) or the [questions you'll be asked](#where-hewpin-stops-and-waits-for-you).

Legend: rounded boxes are steps, diamonds are decisions, hexagons are points where Hewpin stops and waits for you. "Main thread" means your session; subagents run in their own isolated context.

## Overview

The task's size (its *tier*) sets the path. A small feature skips the separate Test stage and goes straight to Build. Even a small fix starts with a repro test by default. Choose standard for the chat feature if you want a separate tester to lock the keyboard behavior before the implementer starts. A failed review can send the work back to Build.

```mermaid
flowchart TD
    goal(["Your goal or spec"]) --> plan["Plan<br/>scout the repo, assumption ledger,<br/>you confirm tier, checks and criteria"]
    plan --> tier{"Tier"}
    tier -- "small feature" --> build
    tier -- "small fix" --> test
    tier -- "standard" --> test["Test<br/>tester writes and locks acceptance tests"]
    tier -- "large" --> slices["Split into slices<br/>each runs Test, Build, Review,<br/>then one whole-branch review"]
    test --> build["Build<br/>implementer makes the tests pass"]
    build --> review{"Review<br/>separate reviewer: passes?"}
    review -- "blocking findings, rounds left" --> build
    review -- "fix-round cap reached" --> you{{"You decide"}}
    review -- "pass" --> done["Done<br/>AGENTS.md proposals, commit and PR draft"]
    slices -.-> done
    done --> commit(["You approve the commit"])
```

## Large tier: slices

Plan splits a large task into ordered slices. Each slice runs Test, Build and Review. When the last slice passes, one review covers the whole branch.

```mermaid
flowchart TD
    plan(["Plan: slices S1..Sn with their ACs, confirmed"]) --> test["Test slice Sk<br/>tester writes and locks tests"]
    test --> build["Build slice Sk<br/>implementer"]
    build --> review{"Review slice Sk<br/>passes?"}
    review -- "blocking findings,<br/>rounds left" --> build
    review -- "cap reached" --> user{{"You decide: raise the cap (Build), fix by hand (Review),<br/>accept (counts as a pass) or go back to Plan"}}
    review -- "pass: mark Sk passed" --> more{"More slices?"}
    more -- "yes" --> test
    more -- "no" --> whole{"Whole-branch review<br/>against the base commit"}
    whole -- "blocking findings,<br/>rounds left" --> fix["Build fix round<br/>no new tests"]
    fix --> whole
    whole -- "cap reached" --> user
    whole -- "pass" --> done(["Done"])
```

## Fixing a bug

`/hewpin-fix` runs the same stages with `kind: fix` in the task file. The differences:

- **Plan**: your goal is restated and you confirm it along with the effort profile, then the scout reads your bug report, log or issue. You are asked once for missing evidence (error text, steps, expected behavior) and confirm a root-cause hypothesis.
- **Test never skips**, at any tier. The tester writes a `[repro]` test for the correct behavior and locks it only after it fails for the reported reason, not for an unrelated one. A `[regression]` test covers behavior that must keep working and passes already.
- **No repro stops the task.** If the tester cannot reproduce the bug, you choose: add evidence, say which unit is at fault (a new `[repro]` criterion is recorded), or stop; stopping marks the task `stopped`. If you insist on going on without a locked repro test (none reproduces the bug, or it cannot run on your machine), you get one warning; after your yes the fix goes on to Build, the implementer adds the tests it can, and the task file and the PR draft say that no test reproduced the bug.
- **Build** names the root cause first and fixes it; suppressing the symptom (catching the error, special-casing the input) is not a fix.
- **Review** checks that the fix addresses the root cause and lists sibling code with the same flaw. After the last review passes you decide whether to include the siblings. When there are minor findings too, the same prompt asks which of them to fix. Including the siblings goes back to Plan and Test for their repro tests, and the minor findings you picked are fixed in that same build; otherwise the siblings are recorded under `## Follow-ups` in the task file.
- **Done** puts the root cause, the repro test failing before and passing after, and the follow-ups in the PR draft.

## Parking work you find along the way

`/hewpin-park` captures work you notice while doing one task so the task does not grow. It restates the finding for you to edit, asks whether it blocks the current task (the recommendation is no), and writes a stub in `tasks/` with `status: proposed`. The current task's scope, tests and diff do not change; the stub is listed under its `## Follow-ups`, except in a session that does not work on that task, which leaves it alone. A blocking stub is best run first in a new worktree (see [Running tasks in parallel worktrees](#running-tasks-in-parallel-worktrees)).

Later, `/hewpin-flow` or `/hewpin-plan` without a goal lists the proposed stubs: start one (it goes through normal Plan in a fresh session), drop it, or begin a new task. Done lists the stubs found during a task, drafts issue text for each (shown, filed only when you ask) and adds a Follow-ups section to the PR draft when there are any. The commit message and PR draft are kept short and in plain words (`prompts/commit-and-pr.md`).

## Pausing a task

Ask to pause when you want this folder for something else now and the task later. Hewpin pauses only when you ask. The task keeps its stage, locked tests, history and any open question, and its file moves to [`tasks/paused/`](enforcement.md#paused-and-completed-tasks). With uncommitted changes, nothing happens until you choose:

- **Stash**: continuing the task puts the stash back, all of it or nothing. When it does not fit (a conflict, a change of yours that is not staged in a file it writes, a file it changes that your sparse checkout leaves out, or a file in its way that git does not track, also an ignored one, or an empty folder where it has an untracked file), or your git is older than 2.38, the folder stays as it is, the stash is kept and you get the command that applies it. Changes inside a submodule cannot be stashed, nor can a submodule that was moved to another commit or removed, and neither can uncommitted files of Hewpin itself in a repository install. Stashing is also refused when an ignored file lies where git would put a tracked file back (in a folder that replaced the file, or as a file that replaced a folder).
- **Commit to a working branch**: you see the branch and the message first.
- **New worktree**: the task stays in progress here and the other work starts in [its own worktree](#running-tasks-in-parallel-worktrees).
- **Leave them in the folder**, after one warning: the next task there sees them, and its checks and review include them.

`/hewpin-flow` without a goal continues the task in progress at once. When the folder has none, it offers the paused tasks of this folder next to the stubs. A continued task in its first Plan moves to the newest commit and says so. Later on, when another branch is checked out or there are new commits, you choose whether to include that work in the review or switch branches first. While the task had no commits of its own at the pause, you can also leave that work out of the review.

## Running tasks in parallel worktrees

One task runs per git worktree, each in its own session, so a new goal does not wait on an unrelated task. Each worktree holds its own tasks in `.hewpin/` (see [Installation](installation.md#worktrees)).

When you give `/hewpin-flow`, `/hewpin-plan` or `/hewpin-fix` a new goal, the skill runs the [state tool](installation.md#run-the-state-tool) command `hewpin.mjs tasks`, a read-only listing of the open tasks, paused tasks and parked stubs in every worktree:

- A task that looks related to the goal: you are asked whether to continue it, a paused one only while this worktree has no task (otherwise you are told that it can be continued once the worktree is free). If it is in another worktree, nothing starts here; you get the command to continue it there. Which tasks are related is the agent's judgment, and it asks when unsure.
- Only unrelated tasks, and this worktree has no task: the goal starts here.
- This worktree is occupied (it has a task, Plan stage included): the skill says what occupies it and suggests a new worktree. It never offers to close or shelve an unrelated task, and never suggests pausing it. On yes it runs `hewpin.mjs worktree "<title>"`, which creates the sibling folder `../<repo-folder>-<slug>` on a new branch `<slug>` from `origin/HEAD` (else `main` or `master`, else `HEAD`; `--base <ref>` overrides), writes a `status: proposed` stub with your goal there, and prints the command to start a session in it:

```bash
cd ../my-repo-add-export && claude "/hewpin-flow"      # Claude Code
cd ../my-repo-add-export && codex '$hewpin-flow'       # Codex
cd ../my-repo-add-export && pi '/skill:hewpin-flow'    # pi
```

`/hewpin-fix` adds `--kind fix`, so the stub keeps `kind: fix` and the new session still locks a repro test first (the default is `feature`). The new session lists the stub and plans from it in a fresh session. If the skill says the new worktree lacks the repo-mode install, run `npx hewpin update` there before starting the new session. A stub from any worktree can start in a new worktree with `hewpin.mjs worktree "<title>" --stub <file>`; the original is marked `status: moved` and never deleted. Codex may ask for one sandbox approval to create the worktree (unverified; Codex support is WIP).

When Done closes a task in a linked worktree, it offers `hewpin.mjs carry`, which copies the worktree's proposed stubs to the main checkout's `tasks/` and marks the sources `status: moved`, so they outlive the worktree.

## Choosing what to work on

`/hewpin-triage` suggests what to work on before you start a task. It reads Hewpin's own unfinished tasks (stubs, paused tasks and tasks in progress in any worktree) or your GitHub issues, through `gh`. It cannot read Jira, YouTrack or other trackers yet, but it ranks issues you paste.

1. It asks which issues you mean, unless a hint typed after the command makes that clear. Any other limit in the hint narrows the list, as in `/hewpin-triage GitHub, only bugs`.
2. With up to about 100 open GitHub issues it reads each one in full. With more, it goes through all titles and labels first, reads the most promising ones in full and says how many it did not.
3. It shows at most five suggestions, the best first: one issue, or a group that one change could cover, each with the reason, a rough effort and what the reason is based on. A problem ranks by how much harm it does and how likely it is, a feature by how much it helps, and problems seen in real use come before those found only by reading code. The issues are not checked against the code.
4. You pick one, change a group, name something else or pick nothing. A pick goes straight on as `/hewpin-flow` with one goal that names the issue numbers.

It only reads GitHub: it never comments on, labels, edits or closes an issue, and it saves no file. You can run it while a task is in progress in the folder: that task stays as it is, and a new goal is offered a new worktree.

## Understanding an unfamiliar codebase

`/hewpin-explore [folder]` writes a walkthrough of a codebase, or of one folder of it, for someone new to it. It changes no code and runs no commands from the repository. Nothing outside `.hewpin/` is written unless you ask to copy the walkthrough in.

1. A scout maps the scope. If the working tree has uncommitted changes, you are asked whether to commit or stash first or go on; going on is recorded in the walkthrough header. You confirm the outline: the components (4 to 8 is readable) and one to three key flows to trace.
2. One read-only scout per component reports what it does, what it depends on, and where, with `path:line`.
3. The main thread writes the walkthrough and a list of claims, each with its `path:line`.
4. An answer pass: a scout gets only the open questions and looks for answers in the docs, `CLAUDE.md`, tests and git history. Answers become claims, defects go under "Possible problems found", and the rest stay under "Questions only the team can answer".
5. A fresh scout gets only the claim list and tries to disprove each claim. Refuted claims are fixed; `narrower` claims (true, but narrower than written) are narrowed or get the caveat folded in; unconfirmed ones are removed or moved to "Questions only the team can answer", and unconfirmed diagram edges are removed or drawn dashed.
6. You see both lists but are asked only about "Questions only the team can answer" and may answer any; your answers are marked as not verified in code.

The walkthrough goes under `.hewpin/explore/<date>-<scope>/walkthrough.md`, which is gitignored. It opens with what the system is, defines its words, then shows a context diagram and a component diagram before any detail. Runs resume from the files in that folder after an interruption. To abandon an unfinished run and start another, [set up the state tool](installation.md#run-the-state-tool) and run `node "$HEWPIN" explore . --new` for the whole repo, or replace `.` with the folder you were exploring. Then run `/hewpin-explore` again with the same scope. Copy the walkthrough into the repo yourself when you judge it good enough. That offer is withheld while a task is in `test`, `build` or `review`, so the copy does not join that task's diff.

## Keeping instruction files short

The files that tell agents how to work in your repository (`AGENTS.md`, `CLAUDE.md` and the docs they link) tend to grow with every lesson. A tool loads the main ones in every session, so each entry nobody needs costs tokens and attention. `/hewpin-tidy` cleans them up. Run it at any time, with or without a task; Done offers it when the files a tool loads at the start pass a [size limit](enforcement.md#size-of-instruction-files).

1. The state tool measures the files and lists missing paths, links and npm scripts, and entries repeated word for word. This needs no model.
2. The agent asks four questions about each entry: can an agent see it in the code, can a tool check it, does it matter only in one area, or does it belong in the main file?
3. You see one list that says what to keep, move to a linked doc, turn into a check, merge or delete, each with its reason, and approve all changes, some or none.
4. Only the approved entries change; the whole file is never rewritten. An entry that a test, lint rule or hook could replace stays until that check exists, and you can save the check as a stub.

The changes stay in your working tree; those made at Done join the commit you approve there. While a task is in Test, Build or Review, the changes would join its diff, so the agent says so first. While Codex reviews in the background, it makes the approved changes only after that review has ended.

At Done, a new lesson is compared with the entries and linked docs you already have: it extends or replaces an entry where it can, and adds a line only when nothing fits.

## Plan, step by step

Plan runs in your main thread. Nothing is built until you confirm.

The agent may decide a small detail itself, in any stage, when it follows from the goal, an earlier decision or the code; anything that changes what you see, a name others use or the scope is asked. You see these decisions without an extra stop: those of Plan in the question about the proposal, later ones in the message that ends their stage, and all of them again at Done. Say so when you want one changed.

When one of your answers, or something Plan proposes itself, adds work beyond the goal (something the goal neither asks for nor needs in order to work), Plan says roughly how much it adds and asks whether to keep it in this task or save it as a stub to plan later. Nothing is split off without asking. A criterion that only re-checks behavior an existing test already checks is left out, and the test is named.

```mermaid
flowchart TD
    in(["Goal, or an imported spec"]) --> restate{{"Goal restatement and effort profile<br/>you confirm or correct both<br/>(an imported spec gets only the profile question)"}}
    restate --> scout["Scout subagent<br/>read-only repo map: files, conventions, checks, risks"]
    scout --> ledger["Assumption ledger<br/>every assumption tagged high or low impact,<br/>task file created with plan: draft"]
    ledger --> hi{{"Each high-impact assumption<br/>asked one at a time"}}
    hi -- "answer written to task file" --> more{"More high-impact<br/>items?"}
    more -- "yes, or a new one<br/>raised by an answer" --> hi
    more -- "no" --> lo{{"Low-impact batch<br/>reply ok, or override by number"}}
    lo --> prop{{"One question about the proposal: tier, profile,<br/>fix-round cap, check commands, acceptance criteria, short summary"}}
    prop -- "change something" --> prop
    prop -- "confirm: plan written, plan: confirmed" --> next(["Test (standard, large, any fix)<br/>or Build (small) for a feature"])
```

## Review, step by step

Review is a separate context that judges the change. This thread only dispatches reviewers, merges their verdicts, runs blocked checks and records the result.

The tester, implementer and reviewer all read one shared standards file, `prompts/standards.md` in the installed Hewpin directory: named code rules with a reason each, such as using an existing mechanism before adding branches and keeping one home per fact. Your repo's own docs on architecture and conventions win over it on any conflict.

```mermaid
flowchart TD
    start(["Review"]) --> blind["A full review (blind pass over the whole diff): round 1, or the first<br/>round after going back to Plan or Test (except to Test for a minor finding you picked). Other rounds: the changes since the last review,<br/>plus a check that the earlier findings are fixed.<br/>Runs checks, re-hashes locked tests"]
    blind --> picked{"Checking minor findings<br/>you picked?"}
    picked -- "yes" --> merge
    picked -- "no" --> cross{"Headless cross-agent<br/>review set?"}
    blind -.-> codex["On Claude Code with Codex ready, Codex runs each<br/>verdict pass instead of the Claude reviewer;<br/>on any Codex failure the Claude reviewer runs it"]
    cross -- "yes" --> xa["Headless review by the other CLI.<br/>A missing or failing CLI is skipped, never blocks"]
    cross -- "no" --> merge
    xa --> merge["Merge verdicts: union of blocking,<br/>union of undecided, sum of dropped,<br/>advice: replan wins over patch"]
    merge --> host["Run each blocked check on the host;<br/>a failure there is blocking"]
    host --> b{"Blocking<br/>findings?"}
    b -- "yes" --> chk["Check each blocking finding:<br/>cited lines, proof, named decisions"]
    chk --> doubt{{"Each one it doubts:<br/>you choose fix or dismiss"}}
    doubt -- "all dismissed" --> u
    doubt -- "some left, or none doubted" --> adv{"Advice replan, or the check<br/>says the approach is wrong?"}
    adv -- "yes" --> goback{{"You choose: go back to Plan, or patch"}}
    goback -- "back to Plan" --> replan(["Plan again, with a fresh<br/>fix-round budget"])
    goback -- "patch" --> cap
    adv -- "no" --> cap{"Fix rounds used<br/>= cap?"}
    cap -- "no" --> fail["Record verdict fail"] --> build(["Build fix round<br/>then Review again"])
    cap -- "yes" --> stop{{"Record verdict fail and stop:<br/>you decide about the findings left"}}
    stop -- "raise the cap" --> build
    stop -- "fix by hand" --> hand{{"Hewpin waits while you<br/>change the code"}} --> again(["Review again"])
    stop -- "accept" --> accepted["Log a passing round: each finding left<br/>is dismissed and becomes a follow-up"] --> pass
    stop -- "go back to Plan" --> replan
    b -- "no" --> u{"Undecided<br/>findings?"}
    u -- "yes" --> ask{{"Each one asked: fix or dismiss"}}
    ask -- "any fix" --> cap
    ask -- "go back" --> earlier(["Plan or Test again, with the<br/>same fix-round budget"])
    ask -- "all dismissed" --> pass
    u -- "no" --> pass["Record verdict pass<br/>bound to the working-tree fingerprint"]
    pass --> last{"Final review, with new<br/>minor findings?"}
    last -- "no" --> after(["Done, or the next slice if large"])
    last -- "yes" --> pick{{"You pick which minor findings to fix;<br/>the rest become follow-ups"}}
    pick -- "none" --> after
    pick -- "some" --> small(["Build (Test first for a locked test),<br/>then Review of the changed lines"])
```

The reviewer sorts each finding it can prove by whether it starts a fix round:

- A fix round starts for a problem someone following normal, documented use would run into, when the reviewer can name the steps that lead there, the harm and the fix. A broken requirement or decision counts only when its ordinary case fails, not when its wording happens to cover a rare one. These start one without such steps: an acceptance criterion with no test at all, a security hole or lost data (even when unlikely), a changed locked test, or a failing check. A finding of this kind that the reviewer cannot confirm comes to you to fix or dismiss.
- Minor findings start none: unlikely cases (even real bugs, and even when a requirement's wording covers them), cleanup such as repeated code, and weak tests. They are noted in the review log, and after every final review that passes with new ones, you see those in one list, before the commit question.

Before it reports a finding of any kind, the reviewer looks for the same problem in the rest of the change and names every place in that one finding, so one fix covers them all. Places inside and outside locked tests, and places that need different handling, stay separate findings, as does each changed, missing, re-locked or unlocked locked test.

The minor findings you pick go through Build and then a review of the changed lines. Every finding you pick is listed as a work item right away. One inside a locked test carries the label `🔒 [locked-test]`: it takes the task back to Test first, where the tester fixes it and marks it done, and the review after that still looks only at the changed lines; the list you pick from says next to such a finding that it takes the task back to Test. When every minor finding you pick is inside a locked test, the tester has already fixed them all, so Build runs the checks without the implementer and starts it only when one fails. At every task size, fixing them shows on its own "minor fixes" line of the progress list, every return to Test included; the line above ends at its passed review, and in a large task the slices stay passed. The reviewer gets the findings you picked and checks each against the code. For each locked test the fixes changed or removed, it also checks that its acceptance criterion is still checked. A picked finding whose fix is missing or only partial is a blocking finding, so it goes back to Build under the usual fix-round cap. If you pick at least one, the main reviewer works alone from your answer until the next review that passes, even with the headless cross-agent review on; after that your settings apply again. The ones you leave become follow-ups in the task file and in the PR draft. After the fixes pass their review, you are asked again when there are new minor findings, meaning those reported since your last answer, failed reviews included; picking none ends it. The same holds after a go-back from Done or after included siblings. The ones you did not pick are not asked about again. On a fix where you also include siblings, the ones you pick are ordinary work of the new plan instead, without a "minor fixes" line or a review of their own (see [Fixing a bug](#fixing-a-bug)).

Build also runs the checks without the implementer after you go back to Test in the middle of Build because a locked test is wrong, once the tester has corrected it and every work item of the slice being built (or of the whole branch, or of a task without slices) is done, at least one of them without the `[locked-test]` label. The implementer starts when a check fails, when a work item is still open, and after a return to Test from Review or Done.

Each verdict carries one piece of advice from the reviewer: patch the findings, or go back to Plan because they cannot be fixed without reworking the plan's approach, with a reason. In a later round the reviewer leans toward going back to Plan when a blocking finding repeats the place or kind of an earlier one. Before a fix round starts, Hewpin checks each blocking finding itself against the code it cites, its proof and any decision it names, without running the tests. A finding it doubts is real comes to you first, as fix or dismiss, one at a time, and a dismissal is logged with your reason. For the findings left, when the advice is to go back to Plan, or the check says the approach is wrong, you choose between going back to Plan, which reopens only the decisions those findings question, and patching; when both say patch, the fix round starts and the update states the advice. Round labels such as R3 are never reused; going back with a scope change only starts the fix-round limit again, and the fix round count in the Now line starts again there.

When the fix-round cap is reached, you choose how the task goes on. Your answer is recorded before the wait ends, so a new session picks it up:

- **Raise the cap**: the new cap is saved and the next fix round starts in Build.
- **Fix by hand**: the task keeps waiting while you change the code. When you say you are done, the [fresh session rules](#taking-a-fresh-session-at-a-safe-point) apply before Review runs again.
- **Accept**: the review log gets one more round, a passing one. Each finding left is logged there as dismissed with your reason and becomes a follow-up, and the task goes on as after any passed review.
- **Go back to Plan**: the same as for a wrong approach, with a fresh fix-round limit.

Round 1 of each scope (the task, a slice or the whole branch) is a full review: the reviewer sees its starting context from the task file and the whole diff and nothing else. One go-back keeps the review on the changes: the return to Test right after you pick minor findings, for one inside a locked test. The first review after every other go-back, to Plan or to Test, is a full review too (also after a second go-back before the picked fixes are reviewed), but it keeps counting from the earlier rounds (R3 after two earlier rounds of that scope), not round 1. Other rounds review the changes since the last review, plus the code they touch, and confirm that the earlier findings are fixed. The rest of the change is searched only for other places of a problem found there. When Hewpin cannot tell what changed (there is no record of the last review, or the earlier findings were not saved), it runs a full review instead. The one-line result tells you when a round was one of these.

A reviewer whose checks run in a sandbox, such as Codex's, can meet a blocked check: one the sandbox stops from giving a real result, so it has neither passed nor failed. The reviewer lists it apart from its findings once a small command outside your project's code shows the same limit (a check that hangs is stopped with a time limit and counts too). Before the verdict is recorded, Hewpin runs each blocked check on the host, outside the sandbox, without asking, and tells you the result. One that fails there is a blocking finding. The review passes only when every blocked check succeeded, unless one cannot run on the host either and you choose to go on without it. The tester and the implementer report blocked checks too: the tester does not lock the file that holds that test until the host run, and the implementer changes no code for it. If you go on without a host run in Test, the file is locked although its tests were never seen to fail; a fix's repro test stops the task instead, unless you insist on going on. In Plan, the scout reports a blocked check too: nothing runs it on the host, and that test's result counts as unknown, not as proof of a bug.

A verdict goes stale when the code changes afterwards. Hewpin applies the [fresh session rules](#taking-a-fresh-session-at-a-safe-point) before repeating Review, whether you continue here or resume the task later. Done also re-checks the fingerprint before closing.

When an approved pull changes a locked test, Hewpin sends the task back to Test for those files only. The tester checks that each still tests its acceptance criteria, edits only what the pull broke, and re-locks it. If you take a fresh session before Test, Hewpin keeps the affected files, your approval and whether to return to Build or Review. Test accepts only those re-locks under your pull decision before returning, so Review does not report them. If returning to Review, Hewpin reads the current scope and recounts its fix rounds after the last scope change. A reopened slice stays in scope until it passes and the slice commit is settled. If a commit hook rewrites files, Review checks the same slice again before moving on.

## Taking a fresh session at a safe point

In a fresh session in the same worktree, run `/hewpin-flow` without a goal. After compaction, the hooks bring back the starting context automatically. For the chat task, it might say the goal is multiline chat, the decision is “Enter inserts a newline,” and Build is finished and Review is next.

A safe point is the end of a stage, when the result is on disk. A fresh session can avoid re-reading a long conversation, but it can't guarantee perfect recall or lower costs. A choice made only in chat can disappear, and rebuilding a cache can cost more than continuing a short task. Check the [task file](#reading-the-task-file) before switching. The choice is yours:

- **Before Test, Build or Review:** on any tier, Hewpin recommends a fresh session when the current conversation plus expected growth reaches 80% of the point where the tool compacts it. It gives the current size, expected size and compaction point in tokens, then waits for you to choose before starting the next helper. This includes fix rounds and picked minor fixes, and returns to Test for a go-back or an approved pull. It also applies before Build for undecided findings you chose to fix, and before repeating Review after a hand fix at the limit, a code edit after a pass, or a slice commit hook rewrite. Below 80%, it continues without an offer. When the size is unknown, as in Codex, Hewpin asks only on a large task before the final pass. It never asks or recommends switching on the way into Done or on a helper retry within an unfinished stage.
- **The question about the proposal** includes the choice on standard and large tasks that were not reopened: confirm and continue here, confirm and continue in a fresh session, or change something. Hewpin uses that answer without asking again at the handoff. Small tasks and a plan reopened after Build began get only confirm or change something, so the handoff uses the size rule above. The proposal gives the current size and compaction point in tokens when they are known. At every tier, Hewpin saves the full approved proposal before writing the plan. If interrupted, even after a pause with a commit, Hewpin finishes the missing writes without asking you to approve the plan again.

Expected growth starts at 20,000 tokens for each stage left through Review of the task or slice. After three measured stages, Hewpin uses their average growth per stage. [How full the conversation is](enforcement.md#how-full-the-conversation-is) says where the size and the compaction point come from.

On a large task, Hewpin saves a short handoff note and writes up to five lines of what it learned under `## Notes for Done`, plus any missing decisions, whether it asks or not. At the proposal, it saves the large task's handoff note before asking. On any tier, it writes Notes for Done and missing decisions before switching immediately after Plan.

If you choose a fresh session, type `/clear`, then `/hewpin-flow` on Claude Code, or start a new session and run the flow on Codex. In pi, type `/new`, then `/skill:hewpin-flow`. If you did not answer the offer, Hewpin checks the projection again when you resume, including after compaction, a switch or a pause. This also applies if the session stopped after recording the next stage or reopening Test but before showing the offer. It continues to the saved stage below 80%, and at or above 80% it keeps waiting and shows the updated estimate. If the estimate is unknown, it continues only when it can tell the active session is fresh. A saved answer is used without asking again, even after a pause with a commit before it takes effect.

A new session does not read the whole task file. It reads a starting context: the next step, any question still open in that session, the goal, the current slice's criteria and open work items, the decisions that still apply, the latest review findings and the handoff note. A long one is printed in parts that the agent reads one after the other, and a decision labeled as a one-time step is listed by its id only once it is over. Each subagent gets the part its role may see; a blind reviewer gets no findings and no implementer report. See [Starting context and saved texts](enforcement.md#starting-context-and-saved-texts).

After Plan, helpers do most of the work. You can try a cheaper model for the main thread. On Claude Code, Hewpin also offers this at these points: instead of `/clear`, leave the session and run this in the same folder, then the flow resumes from the task file.

```bash
claude --model sonnet "/hewpin-flow"
```

Start a new session this way rather than typing `/model` inside the old one: `/model` rewrites the whole conversation cache and can also change the default model for later sessions (observed, not documented). Subagents keep their configured models, or the ones the task names, and a role set to `inherit` follows the session model, so it also runs on the cheaper one. Leave Plan on the stronger model, where the decisions are made. Hewpin never switches the model itself, and Codex and pi get no such offer.

## Where Hewpin stops and waits for you

- The goal restatement and the effort profile before the scout (one line above that prompt names the helper models that will run, which you can change for this task; it is no question), each high-impact question, the low-impact batch, and one question about the proposal (tier, settings, criteria, work items and a short summary), which also confirms the plan.
- The keep-or-stub question: when an answer, or something Plan proposes itself, goes beyond the goal, you choose whether to keep it in this task or save it as a stub to plan later.
- Tester `Uncovered` or `Needs` items, and implementer `Deviations` (accept, have it fixed, or go back to Plan or Test; an accepted one and a go-back are recorded as decisions before the task goes on).
- A blocked check that cannot run on the host either, in Test, Build or Review: make it runnable, or decide how to go on without it.
- A model that you or the task named for a helper agent and that cannot run, that the tool rejects, whose run through `codex` or `claude` fails, or whose review returns no valid verdict: you see why before another helper starts, and choose to try again, name another model or use the configured one (see [Models for one task](configuration.md#models-for-one-task)).
- In a pi session, before the first helper agent: when nothing confirms that the helpers load Hewpin's protections, or the agent files they start from do not list them (you see which), you choose whether to go on with unprotected helpers. When the session has no tool that starts helpers, it stops and says how to install one.
- A tester, implementer or reviewer that could not load its starting context: you see the reason and deal with the cause before it is started again.
- A missing task file: a new session, or one after compaction, asks you to restore it instead of going on with the task.
- Each undecided review finding, each blocking finding Hewpin doubts is real (fix or dismiss), and the fix-round cap being reached (raise it, fix by hand, accept the findings left, or go back to Plan).
- While you fix findings by hand after the cap: say when you are done to resume the handoff to Review.
- Minor findings, after every final review that passes with new ones: you pick which to fix now, and the rest become follow-ups.
- On a fix, siblings of the bug, after the last review passes: include them in this fix or list them as follow-ups. With minor findings to ask about too, one prompt holds both questions.
- Blocking review findings that show the approach is wrong: when the reviewer advises it or Hewpin's own check says so, you choose between going back to Plan and patching.
- On a large task, the slice commit question after each slice review passes (commit the files added to git's index with the shown message, or not; an untracked nested git repo or a linked worktree of this repo is left out and named, with a `git submodule add` hint).
- The [fresh session offer](#taking-a-fresh-session-at-a-safe-point) before Test, Build or Review: continue here or in a fresh session.
- When you ask to pause a task that has uncommitted changes: you choose to stash them, commit them to a working branch, start the other work in a new worktree instead of pausing, or leave them in the folder after one warning (see [Pausing a task](#pausing-a-task)).
- When a continued task finds another branch or new commits, after its first Plan: you choose to include that work in the review or switch branches first, or, only while the task has no commits of its own, to leave it out.
- A commit refused because the branch is not a working branch, at a slice or at Done: after one warning with the reason you choose a new branch (a suggested name you may change), commit on this branch anyway, or skip the commit.
- A commit that fails, at a slice or at Done: git's error is shown and you choose retry, skip (the changes stay added to git's index and the task goes on) or commit it yourself.
- When you insist on something Hewpin refuses, at any point: one warning with what could go wrong and a safer way, then it waits for your yes.
- New upstream commits found before Plan and Build (Build asks only when they touch the task's files or feature).
- A moved branch: at the start of Build and Review, new commits since the task's base commit that are already on the upstream branch and that Hewpin did not make (once per HEAD): whether they are pulled commits, left out of the review, or this task's own.
- Going back from Done: when you say at a Done question that something needs fixing, it asks whether to go back to Plan, go back to Test, or stay in Done.
- At Done, when your instruction files pass a size limit: it offers to run `/hewpin-tidy` now, or not.
- In `/hewpin-tidy`: you approve all changes in its list of entries, only some, or none.
- In `/hewpin-triage`, unless your hint makes it clear: which issues you mean (Hewpin's own tasks, GitHub issues or another tracker), and what to read instead when it cannot read them.
- In `/hewpin-triage`: which suggestion to work on, or none.
- Each `AGENTS.md` or docs change, the commit message and PR draft, and the commit question at Done: commit with that message, or not.
- Before a push, a PR or any other operation on your remote that you asked for: it names exactly what it will do (for a push every commit, the remote and the branch, and which commits have not passed a review) and does it only after your yes. This also works after a task is closed.

When you park work, explore code, tidy the instruction files, triage issues, insist on an override, ask for a remote operation or bring a new goal while one of these questions is open, the question is kept and asked again afterwards, also when the session ends in between.

Your answer to one of these questions in Test, Build, Review or Done is saved before the task moves on. When the session ends right after it, the next one acts on the answer and asks only what is still open. The same holds for your yes to an override or to a remote operation; before a remote operation the new session checks that the branch is unchanged and the operation has not run yet, and asks you again when it cannot tell. See [Starting context and saved texts](enforcement.md#starting-context-and-saved-texts).

It never answers a gate itself, never treats silence as approval, commits only what you approve, and pushes or changes anything else on your remote only when you ask and approve it. You have the final say over its rules: ask for something a rule refuses, such as one commit that skips git hooks, an edit of one locked test in Build or Review, or a force push, and you get one warning with what could go wrong and a safer way. If you still say yes, the agent does it, for that one case only, and with an active task records it in the task file. It never suggests this itself. Refusals that keep the task records correct, such as an unknown command option, stay.

## Plain words in messages to you

Every message the agent shows you follows one shared rules file, `prompts/user-messages.md` in the installed Hewpin directory: say what a thing is in everyday words first, give a name or id in brackets after it, say what each option does, and keep it short. Each skill reads the file once per conversation before its first message to you, and the agent is pointed back to it after compaction. The task file is written for the agents but laid out for you to read, see [Reading the task file](#reading-the-task-file). On Claude Code a hook also checks questions, see [Enforcement](enforcement.md#plain-words-in-messages-to-you).

## Reading the task file

Keep the task file, its task folder and the rest of `.hewpin/` while work is active or paused. They're local and ignored by Git. Hewpin needs them to resume; a new conversation can't reconstruct the record from your code. After Done closes the task, you can discard that completed task file and its matching folder under `.hewpin/tasks/completed/`. You don't have to maintain a spec.

For the chat example, look for the decision that Enter inserts a newline, 🔒 beside the test path during Build and the progress trail leading to Review. The lock is for the task, not a permanent ban on editing the test.

The task file (`.hewpin/tasks/<date>-<HH-MM>-<title>.md`) opens with a progress list under its title: a Now line (the stage, the slice of a large task (after a go-back, the slice or slices being redone), "minor fixes" while the minor findings you picked are fixed, in Build how many work items are done, its fix rounds counted from the Review log, whether it waits for you, how the previous slice ended), then a trail of every step so far, one line per slice, such as `🧩 **slice 1:** Test ✅ → Build ✅ → Review ❌ → Build ✅ → Review ✅`. At every task size, the steps that fix the minor findings you picked sit on a line of their own, `🧩 **minor fixes:** …`. A status icon follows each step: ✅ done, ❌ review failed, ▶️ running now, ⏸️ waiting for you; ↩️ before a step marks going back. The state tool (`hewpin.mjs`) writes the progress list from the history it records, so it is always current and never edited by hand; a hand edit inside it is overwritten at the next write. The settings below it sit in a code block, one per line, and each section heading starts with an icon.

| Icon | Meaning |
| --- | --- |
| ✅ | Stage finished, work item done, or minor fixes or whole-branch work passed |
| ▶️ | Stage running |
| ❌ | Review failed; on a work item, decision or criterion: replaced by a newer one |
| ⏸️ | Paused, waiting for you, with the reason on the first line (during an interruption, the reason of the original question) |
| ↩️ | Went back to an earlier step (before the step) |
| 🧩 | Slice line in the trail (large task), or the "minor fixes" line |
| ⬜ | Work item not done yet, or minor fixes or whole-branch work not passed yet |
| 🔒 | A test file that is locked (before its path on an acceptance criterion), or a work item for a finding inside a locked test |
| 🙋 | Decision you made when asked |
| ☑️ | Decision or assumption you confirmed in a batch |
| ✏️ | Decision where you changed the agent's suggestion |
| 🤖 | Decision the agent made itself, without asking you |

The task file, also called the main file, shows only what is being worked on now. A folder next to it with the same name holds the rest, and the main file links to it:

- `decisions.md`: why each decision was made, what was turned down, and decisions that no longer apply. The main file keeps one short sentence per decision.
- `S1.md`, `S2.md` and so on: each finished slice. A task without slices has `task.md` instead, and later work adds `whole-branch.md` and `minor-fixes.md`. When a review passes, that work's criteria, work items and review rounds move to its file, and one line with the result and a link stays.

If you go back to finished work, it returns to the main file until its review passes again. When the main file grows past 250 lines anyway, a line under the Now line names the section that takes the most room. The details are in [Task folder](enforcement.md#task-folder).

The work items are the ordered list of concrete work the implementer will do, one line each saying what changes and in which files; they sit in a "Work items" section, or under their slice in a large task (the items of whole-branch work sit under a "Whole branch" line after the last slice, and at every task size those of the minor findings you picked under a "Minor fixes" line, unless you included siblings with them; both lines show ⬜ until their review passes). Plan shows them with the rest of the plan, so you can correct them before anything is built. In Build the implementer marks each one done as it finishes it (those labeled `[locked-test]` are the tester's, which marks them in Test) and may add, split, reword or move items, which its report lists and the main thread tells you in a short note without stopping; on a fix round, Build adds one work item per problem before the implementer starts (findings of one review about the same problem share one), and the implementer marks each done; skipping one is a deviation you decide. A criterion's interface and test file sit on indented lines under the criterion, with 🔒 before each test file that is locked at the moment: not before one that a return to Test has opened until it is locked again (or the next Build or Review starts), nor before one whose edit you approved, and before none once the task is done. Each entry carries an origin label that says whose idea it was and when, such as `[from Reviewer, after S2 R5]` for a finding from review round 5 of slice 2, or `[from Planner, first plan]`; the names are Planner, Reviewer, Tester, Implementer, User and Main thread. Each addition to Notes for Done has its label on the line above it, and every return to Plan or Test is a line in the review log. When a return to Plan changes a work item or criterion, the old one stays where it was, crossed out, and names the new one (a replaced decision moves to `decisions.md`, crossed out the same way): `- W1 ❌ [from Planner, first plan] ~~Add a retry [src/send.ts]~~ (replaced by W4)`. The new work item goes to the end of its slice's list, so the list reads in the order of the work. The state tool writes the icons, numbers and origin labels itself, because the agent changes the task file only through its commands. A task file written before this layout keeps working: it gains the progress list at the next tool write and its folder at its next passing review, and its old entries stay without a label.

## What the hooks do along the way

The hooks act only in a session that started, continued or moved on the task, and in its helpers; every other session is left as if Hewpin were not installed (see [Which sessions the hooks act in](enforcement.md#which-sessions-the-hooks-act-in)).

- **Locked-test guard**: during Build, blocks supported edits to locked test files, except one whose edit you approved. Shell writes bypass the guard; Review checks the hashes.
- **Stop gate**: in Build and Review, blocks the main thread from ending a turn without a passing verdict that matches the current working tree. It stands down for your decisions and lets the stop through after three blocks per stage.
- **Context restore**: after context compaction, the session's starting context is printed again, the next step and any open question first; when it does not fit the hook's output limit, it names the command that prints the rest. pi has no such limit, so there all of it comes back.
- **Compaction instructions** (Claude Code only): before a compaction, tells the summary to keep the task file path, the stage, any open question, unresolved review findings and decisions not yet in the task file.
- **Question check** (Claude Code only): while a task is active, a question to you that names a task id with no plain description before it is sent back to the agent for a rewrite; after 2 denials in a row it goes through.

Details and limits: [Enforcement](enforcement.md).
