# Benchmarking token cost

How to measure what a Hewpin task costs on the main thread, so two Hewpin versions can be compared. For maintainers; Claude Code only, because the report reads Claude Code transcripts.

The benchmark runs one fixed task twice: once on the installed version you want as the baseline, once after installing the version you want to test. Both runs must use the same model, the same billing mode (a Claude subscription, or an API key with usage credits) and the same answers at every gate, which the answer sheet below fixes. One run is one sample, so treat a small difference as noise.

## Check the cost without a model

```bash
npm run check:cost
```

Run this in the Hewpin checkout, on the branch with your change. It takes under a minute and prints the bytes of each skill, agent file and prompt, of `CLAUDE.md` and its topic pages in `docs/agents/`, and of the main `hewpin.mjs` command outputs with 0 and with 68 locked files. Each line compares the commit where the branch left `main` with your working files, uncommitted changes included. The check looks at your local `main` and at `origin/main` as last fetched, and uses the newer of the two commits. The commands run in throwaway repositories, so your task and home folder stay as they are.

The command lines also show the median run time. A few milliseconds between two runs are noise. The check never fails because something grew; the cost check rule in [CLAUDE.md](../CLAUDE.md) (Conventions) says what to do then. It does not show how a wording change affects what a model does; the benchmark below does.

## Run the task

1. From the Hewpin checkout, copy the fixture to a temp folder named after the run, and make it a git repo. Use `baseline` for the first run and `after` for the second, so each run has its own folder and its own transcripts:

   ```bash
   RUN=baseline
   cp -r bench/fixture /tmp/hp-bench-$RUN
   cd /tmp/hp-bench-$RUN
   git init
   git add -A
   git commit -m "fixture"
   node --test
   ```

   The tests pass before you start.

2. Start Claude Code in `/tmp/hp-bench-baseline` (or `/tmp/hp-bench-after`) and run `/hewpin-flow`. When the run is done, return to the Hewpin checkout for the report.
3. Paste this goal, word for word:

   ```text
   Add summarizeByCategory(items) in src/summary.mjs and export it from src/index.mjs. It returns one entry per category, { category, lines, totalCents }, sorted by category name. lines is the number of items in the category and totalCents is the sum of their line totals. Categories match case-insensitively and keep the spelling of the first item seen. An empty list returns an empty array.
   ```

4. Answer every gate from the answer sheet. Do not add instructions of your own.

## Answer sheet

Give the same answer at the same gate in both runs.

Earlier recorded results came from the flow with two questions about the plan (the proposal, then its confirmation).

| Gate | Answer |
|---|---|
| Goal restatement | Confirm as written, with the recommended profile (`balanced`) |
| Each high-impact question | The option marked recommended |
| Keep-or-stub question (work beyond the goal) | Keep it in this task |
| Low-impact batch | `ok` |
| The one question about the proposal | Confirm, with tier `standard`, profile `balanced` and defaults for the rest. If offered a session choice, continue here in both runs |
| Fresh session offer before a helper stage, including repeat Review (only when Hewpin asks) | Continue here |
| Tester report (`Uncovered`, `Needs`) | Accept as written |
| Implementer report (`Deviations`) | Accept as written |
| Blocked check that cannot run on the host either | Go on without it |
| A named helper model that cannot run | Use the configured one |
| Moved branch (new commits on the upstream branch) | Pulled, leave them out |
| New-branch question (commit refused on a blocked branch) | Skip |
| Undecided review finding | Fix it |
| Blocking finding Review doubts is real (fix or dismiss) | Fix it |
| Blocking findings that show a wrong approach (go back to Plan, or patch) | Patch |
| Minor review findings (which to fix; on a fix, also in the prompt that asks about siblings) | None |
| Siblings of the fixed bug (fix tasks only) | List them as follow-ups |
| Fix-round cap reached | Stop the run and note it; do not compare it |
| Done: `AGENTS.md` or docs proposals | Decline each |
| Done: offer to run `hewpin-tidy` (instruction files over a size limit) | No |
| Done: commit message and PR draft, and the commit question | Accept the draft; decline the commit |

Run the task to Done. A run that stops early or answers a gate differently is not comparable. Do not edit the code by hand, add a commit hook, pause the task or interrupt a stage handoff to force an offer for this fixture. Use the [dogfood checklist](dogfood-checklist.md) for those cases.

## Find the session id

Claude Code stores each session as a transcript named after its id, in a project folder named after the working folder. Each run has its own folder, so the transcripts of the two runs do not mix:

```bash
RUN=baseline
ls -t ~/.claude/projects/*hp-bench-$RUN/*.jsonl | head -1
```

The file name without `.jsonl` is the session id. If you cleared the context during the run, the run has more than one transcript; pass the run's project folder, and the report covers each:

```bash
ls -d ~/.claude/projects/*hp-bench-$RUN
```

## Report each run

Run these from the Hewpin checkout. Read the transcript with the usage report. A session id, a transcript path or a folder of transcripts all work:

```bash
RUN=baseline
node scripts/usage-report.mjs ~/.claude/projects/*hp-bench-$RUN
node scripts/usage-report.mjs ~/.claude/projects/*hp-bench-$RUN --json > $RUN.json
```

Set `RUN=after` for the second run.

The text report has one block per session: a main-thread line, one line per stage, one line per subagent role. `--json` prints the report as an object for one session or an array for a folder, with the same numbers. The commands above save the baseline run as `baseline.json` and the second run as `after.json`.

A cost shows as `cost unknown` when a model has no price in the script's table. The tokens are still reported.

## Compare

Compare these three numbers for the main thread, summed over all transcripts of a run when there are several:

| Number | Where in the JSON |
|---|---|
| Cache-read tokens | `main.cacheRead` |
| Turns | `main.turns` |
| Total cost | `main.costUsd` plus each role's `costUsd` |

Report the real change in each, whichever way it goes. This `standard` task reaches the offer between stages only when the projected size is at least 80% of the compaction point. Note whether either run reached it.

## Measure a starting context

Every session and helper begins by reading its [starting context](enforcement.md#starting-context-and-saved-texts), so its size is a cost of each. For an active task, [set up the state tool](installation.md#run-the-state-tool) and run this in the same shell at the task's worktree root. It prints the length of every part for each role, and each part stays under 30,000 characters:

```bash
for ROLE in main tester implementer reviewer; do
  node "$HEWPIN" context "$ROLE" > /dev/null || exit 1
  N=1
  while PART=$(node "$HEWPIN" context "$ROLE" --part "$N" 2> /dev/null); do
    echo "$ROLE, part $N: ${#PART} characters"
    N=$((N + 1))
  done
done
```

For the reviewer this is the blind pass. To measure the effect of labeling a one-time step, set `DECISION` to its decision id from the task file. Compare the sizes before and after `node "$HEWPIN" edit "$DECISION" --once </dev/null`. The number for `main` drops only when the next stage begins.

## Results

Four runs of the fixture task, all on model `claude-opus-5-5`, `standard` tier, `balanced` profile, on a Claude subscription, where the main thread writes its cache with the 1-hour TTL. "This change" is the first loopwright version that has `lw.mjs brief`. Main cache-read, main cost and total cost come from `main.cacheRead`, `main.costUsd` and the sum with each role's `costUsd`; main turns from `main.turns`. For `after3` the figures are summed over its two sessions.

| Run | Date | loopwright | Fresh session | Main turns | Main cache-read | Main cost | Total cost |
|---|---|---|---|---|---|---|---|
| baseline | 2026-11-14 | installed 0.1.6 (before this change) | no | 42 | 2,766,163 | $1.37 | $1.66 |
| after | 2026-11-15 | this change | offered, not taken | 38 | 2,367,896 | $1.22 | $1.50 |
| after2 | 2026-11-15 | this change | offered, not taken | 36 | 2,280,161 | $1.19 | $1.47 |
| after3 | 2026-11-15 | this change | taken (two sessions) | 41 | 2,235,629 | $1.47 | $1.75 |

One setup call per stage, a `stage` or `reopen` that writes the header, and chained commands cut main-thread turns by 10 to 14% and total cost by about 10 to 11% (`after`, `after2`).

Taking the fresh session (`after3`) cut cache-read tokens a further 2% but raised cost. The new session wrote its cache again: cache-write grew from 61,711 to 89,604 tokens against `after2`, and output grew from 11,952 to 15,439 tokens. A 1-hour cache write costs 40 times a cache read ($8 against $0.20 per million tokens on Opus 5.5 on a subscription; see [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing)). On a short task the fresh session therefore costs more. It is expected to pay off only when much of the task remains.

Each configuration is one sample, so small differences are noise.

### Simplify step

The Simplify step, once run at the start of Review, was removed. Across 12 tasks that ran it, the user kept 16 proposed cuts and declined 3. Counted from the `- Simplify:` lines and the Simplify decisions in each task's review log. Each task lost about 3 to 10 lines in total, and each applied cut was 1 to 6 lines: merged or deleted test cases and trimmed doc sentences; 2 were real code fixes. Per task it cost about $0.55 in agent spend (the reviewer proposing the cuts and the implementer or tester applying them) and one more question for the user to answer. The cuts were small for that cost, so the step was removed rather than made opt-in, which would have kept all its code and tests to maintain for few users.

### Replay of past reviews

Past reviews were rebuilt from reviewer transcripts, checked against the recorded checksums of the locked tests, and reviewed again by the reviewer subagent. All replays ran the real `loopwright-reviewer` subagent on Opus 5.5, except the Sonnet runs under "Change review on Sonnet". The locked test files matched their recorded checksums and the test counts matched the original runs. Costs are per run at list prices.

Replay states are rebuilt from session transcripts into a session scratchpad and are lost when it is cleared; a new replay must rebuild them first, which costs more than the review runs.

**Reviewer effort.** Five past failed reviews, reviewed again at the original effort and one step lower.

| State | `xhigh` | `high` | `medium` |
|---|---|---|---|
| Usage report and benchmark doc | $1.14 | $0.48, $0.59 | |
| Per-worktree layout | $1.16 | $0.53, $0.57 | |
| Pulled locked tests | $1.49 | $0.77, $0.70 | |
| Shared code standards | | $0.42 | $0.31 |
| Scout effort flag | | $0.34 | $0.35 |

`xhigh` to `high` cut cost by 51 to 53%. Every correctness finding the `xhigh` run made, the `high` runs made too. One cleanup finding (a helper with one call site) was found by `xhigh` and missed by both `high` runs. Separately, 4 of the 11 original findings were not found again by any run at any effort: one review catches only part of what another would.

**Main thread on a cheaper model.** In the session history, Sonnet main threads cost about half of Opus at similar turn counts (227 turns for $6.54 against 241 for $14.20), and Fable about double Opus. A check of four Sonnet and seven Opus sessions found no gap in how findings were relayed or in skipped steps.

**Change review.** The "after the fix" state of the same five reviews, reviewed in full and as a change review, both at `high`. What changed since the previous review was 2 to 20% of the whole change.

| State after its fix | Full | Change review |
|---|---|---|
| Usage report and benchmark doc | $0.69 | $0.57, $0.36 |
| Per-worktree layout | $0.58 | $0.25 |
| Pulled locked tests | $0.84 | $0.42, $0.35 |
| Shared code standards | $0.52 | $0.22 |
| Scout effort flag | $0.39 | $0.17 |

About half the cost in total. Where the fix was only partial, both change reviews caught it and the full review did not. Open undecided findings were carried forward correctly. The full reviews raised three blocking findings in code the fix had not touched, which the change reviews by design did not look at; in the effort replays, round 1 with today's reviewer found those same three in almost every run.

In the session history, of 12 later-round findings that could be placed in a tracked file, 10 were in files the fix round had changed.

**Change review on Sonnet.** The same five "after the fix" states, change-reviewed on Sonnet 5.5 and on Opus 5.5, both at `high`, with today's reviewer procedure and the same prompt. One run per model and state.

| State after its fix | Sonnet | Opus |
|---|---|---|
| Usage report and benchmark doc | $0.17, fail | $0.48, fail |
| Per-worktree layout | $0.09, pass | $0.19, pass |
| Pulled locked tests | $0.13, pass | $0.42, pass |
| Shared code standards | $0.08, pass | $0.20, pass |
| Scout effort flag | $0.07, pass | $0.17, pass |

Sonnet cost $0.54 in total, 37% of Opus at $1.46. The four passing states match the earlier Opus runs. The usage-report state is the only one with anything left to find, and each model caught a different real gap over three runs. All three Sonnet runs used today's reviewer procedure; two of the three Opus runs are the 2026-11-27 change-review replays in the table above, which used an older copy of the procedure, and one used today's:

| Gap | Sonnet | Opus |
|---|---|---|
| Fixed run folders in `docs/benchmarking.md` mixing repeat benchmarks | 0/3 | 3/3 |
| Stage call with a quoted variable in `scripts/usage-report.mjs` | 3/3 | 0/3 blocking |

At `xhigh`, three Sonnet runs on that state cost $0.49 to $0.56, more than Opus at `high` ($0.48), and the benchmarking gap stayed at 0/3. Higher effort removed the saving without closing the blind spot. Change reviews therefore stay on the reviewer's configured model.

**Tried and dropped.** Telling the reviewer to judge impact before investigating a candidate cost 4% more over eight runs, with no change in findings.

**Limits.** Five states, one or two runs per setting, all from this repo. The Sonnet comparison is one run per model on four states, and only the usage-report state had anything to find. None of the five was a fix task, so the fix-task rules of the change review are designed, not measured. The replay reviewers saw today's `CLAUDE.md` and today's reviewer procedure, which hold rules learned after the original reviews.

### What starts a fix round

Measured on 2026-12-23, because tasks kept going round on minor findings. Two questions: does the blind pass find real problems, and which findings should send a change back?

**Past reviews.** The verdicts still on disk since 2026-11-23 held 829 findings (286 from loopwright, 543 from one task of another project). Judges that did not know the reviewer or the kind of review sorted each one: would someone following normal use run into it?

| Kind of review (loopwright) | Rounds | Found a new ordinary-use problem |
|---|---|---|
| First full review | 53 | 23 (43%) |
| Full review again in the same scope | 32 | 8 (25%) |
| Change review | 96 | 5 (5%) |

Over both projects, 107 of the 163 rounds that reported something (66%) held no ordinary-use problem. Of 303 blocking findings that were unlikely cases, 299 argued that a requirement covered the case. So the blind pass stays, and the Blocking list changed: a finding blocks when the reviewer can name the ordinary steps that lead to it, the harm and the fix. Everything else with proof goes on the minor list.

**Cost of each kind of review.** The loopwright reviews behind the table above, plus the second passes: average cost and median time per run, with the number of runs in brackets.

| Kind of review | Claude (Opus 5.5) | Claude (Fable 5.2) | Codex (`gpt-6.3-astra`) |
|---|---|---|---|
| First full review | $0.71, 1.6 min (29) | $2.35, 4.6 min (12) | 1.7M tokens, 2.6 min (12) |
| Full review again in the same scope | $1.09, 3.1 min (8) | $2.34, 3.6 min (5) | 2.2M tokens, 3.9 min (19) |
| Change review | $0.24, 0.8 min (26) | $1.02, 1.8 min (23) | 1.2M tokens, 2.8 min (47) |
| Second pass | $0.65, 1.6 min (10) | no runs | 1.7M tokens, 3.4 min (14) |

The Claude runs cost $105 in total. $50 of that went to runs that reported findings but no ordinary-use problem.

Gaps in these numbers:

- Only the reviewer's own run is counted, not the fix round it starts.
- Codex has no dollar figure, only total tokens, most of them cached input.
- The models reviewed different tasks, so the columns do not compare models.

**The second pass was removed.** It checked a change again with the implementer's report. Of the 32 second passes run after the Blocking list changed, none found a new problem that ordinary use would hit ([#232](https://github.com/xuansontrinh/hewpin/issues/232), 2026-12-26), though 0 of 32 still allows a true rate of up to about 9%. Over all 99 passes measured there, the second pass cost about $191 at list prices, against $158 for the reviews just before it.

**Same code, old and new list.** Six merged changes that had already passed review, reviewed again at `high`. The numbers are blocking plus undecided findings; "clean" counts reviews with none.

| Blocking list | Claude (Opus) | Codex (`gpt-6.3-astra`) |
|---|---|---|
| Old: high impact, standards violations included | 7, 1 of 6 clean | 19, 0 of 6 clean |
| First version: ordinary use or a broken requirement | 3, 3 of 6 clean | 8, 2 of 6 clean |
| Current: scenario, harm and fix | 0, 6 of 6 clean | 2, 4 of 6 clean |

Both findings left under the current list were ordinary-use problems. Two more merged changes, not used to write the list, came back clean from both reviewers.

**Planted bugs.** Four of the changes got one ordinary bug each that the related tests did not catch, such as an option that is silently ignored. Under the current list both reviewers blocked all four (8 of 8).

**Limits.** One run per reviewer and list, all on loopwright's own changes. The judges were one AI model, so the sorting is consistent, not proven right; the findings of the other project were sorted once. A single review still misses things: one ordinary-use problem was blocked in some runs and not reported in others.

To repeat it, clone the repo at the merged change, put the task file without its review log into `.loopwright/`, delete the clone's `main` branch so later fixes stay hidden, and start Claude reviewers with `LOOPWRIGHT_ROLE=reviewer`. With `LOOPWRIGHT_HOOKS=off` the setting reaches `npm test`, and the hook tests fail.

### Rules moved to topic pages

Measured on 2026-12-26 on Opus 5.6 at `high`, when `CLAUDE.md` went from 40,959 to 12,110 bytes and its single-topic rules moved to `docs/agents/`. Four small tasks in this repo each needed one moved rule. Each ran once with the old file and once with the new one, in a throwaway clone, and the prompt never hinted at the rule.

| Task, and the rule it needs | Old file | New file |
|---|---|---|
| Test a refused command: check the command's own message | $0.66, followed | $0.59, followed |
| Read file names from git: use `-z`, so special characters survive | $0.75, followed | $0.63, followed |
| Give the tester a new command: add it to the headless permissions | $1.12, followed | $0.82, followed |
| Add a question to a skill: name it on every list of user gates | $1.22, answer sheet left out | $1.51, followed |
| Total | $3.75 | $3.55 |

A session started with about 31,000 tokens instead of 41,000. Every agent with the new file opened the page that holds its rule, and one to three others. That reading uses up part of the saving, so a task that touches many topics can cost more than before.

**Limits.** One run per task and file, so 5% in total is within the noise. Only the smaller start is certain. In an earlier round of the same eight runs, the agent with the new file left the answer sheet out and the one with the old file did not, so that miss does not depend on where the rule sits.

To repeat it, give the text of `CLAUDE.md` with `--append-system-prompt`, and compare the tokens of the first turn between both versions. In that earlier round `claude -p` did not load `CLAUDE.md` in the clones, and its costs were useless for that reason.
