# CI test times

Why each Node version runs the tests in four Windows jobs and two Linux jobs, what makes them slow, which speed changes were tried, and how CI watches its own speed. For maintainers: read it before you change the test job in `.github/workflows/ci.yml` or the way the tests build git repositories.

The tests stay complete: no test is skipped on any system or Node version to save time.

## Where the Windows time goes

Before the changes below, the `npm test` step took 635 to 1043 s on Windows with Node 24 (8 runs), against about 3.5 minutes on Linux. The tests start many short programs, and starting a program is much slower on Windows. One full run (counted on Linux) started:

- about 40,400 git programs and 6,800 node programs;
- 20,602 of the git programs only to ask for the repository folder, at least 13,900 of them repeats within one command;
- the git programs that build about 1,660 identical repositories with one file.

Median time of one program start, or of one copy, in ms:

| Action | Windows | Windows, git without its launcher | Linux |
|---|---|---|---|
| `git init` | 64 | 50 | 3.4 |
| `git add` | 55 | 33 | 2.2 |
| `git commit` | 75 | 63 | 4.4 |
| `git rev-parse` | 33 | 23 | 1.6 |
| `node -e 0` | 39 | | 21 |
| Copy a repository with one commit and no sample hooks | 15 | | 0.8 |

Outside `npm test`, a Windows job spends about 28 s on setup. Removing the temp folder after the tests takes another 20 to 38 s.

## What CI and the tests do about it

- **Remembered git folder.** `gitTopLevel` in `content/hooks/lib.mjs` asks git once per folder while a process runs. A failed lookup is not remembered, because the folder can become a repository later.
- **Copied template repo.** `test/global-setup.ts` builds one repository per test run, and `makeRepo` and `makeBareRepo` copy it: about 15 ms on Windows instead of about 180 ms. The test repositories lack git's sample hooks, `.git/info/exclude` and `.git/description`, which no test uses. The empty `.git/hooks` folder stays, because commit tests write a hook there.
- **Git without its launcher.** On Windows, the `git` on PATH is a small program that starts the real `git.exe`. A step in `ci.yml` puts the folder of the real one first on PATH. It finds the folder through `git --exec-path`; when `git.exe` is not there, the job prints a notice and uses the launcher.
- **Shards.** For each Node version, four Windows jobs run a quarter of the test files each and two Linux jobs a half each, chosen by `vitest --shard`.
- **Copied sample tasks.** A test that needs a task built with several `lw.mjs` commands gets a copy of one built once per test file (`copiedTask` in `test/hooks/copied-task.ts`).
- **One run per pull request.** A new push cancels the pull request's older CI run. Runs of pushes to main are never cancelled: a manual staging run needs passing CI on that exact commit.

## Timings

### Whole CI jobs, before and after

CI before and after the remembered git folder, the copied template repo, git without its launcher and two Windows halves. Time of a whole job in s, setup included, not corrected for machine speed. Each cell lists its runs in the same order:

| Job | Before (2 runs) | After, half 1/2 (3 runs) | After, half 2/2 (3 runs) |
|---|---|---|---|
| Windows, Node 22.14 | 1110, 1117 | 350, 382, 351 | 323, 269, 278 |
| Windows, Node 24 | 963, 1081 | 329, 278, 213 | 212, 293, 314 |
| Windows, Node 26 | 965, 1043 | 247, 243, 315 | 303, 324, 321 |

The slowest Windows job decides how long CI takes: it went from about 18.5 minutes (1110 and 1117 s) to about 6 (350, 382 and 351 s). The Linux jobs, still one per Node version, show no clear change: 180 to 262 s before, 170 to 222 s after.

### Each change on its own

Whole test suite in one job on GitHub's Windows runners, Node 24, commit c77abca plus a prototype of each change. Each cell lists its three runs in the same order. The ratio is the vitest time divided by the `format:check` time; compare the ratios, not the seconds.

| Variant | vitest, s | `format:check`, s | Median ratio | Change |
|---|---|---|---|---|
| Unchanged | 590, 660, 688 | 4.099, 5.141, 5.073 | 136 | |
| Remembered git folder | 478, 630, 769 | 4.133, 5.748, 7.272 | 110 | -19% |
| Copied template repo | 685, 873, 916 | 5.932, 15.572, 14.008 | not usable | |
| Both | 482, 603, 639 | 5.314, 6.341, 6.914 | 92 | -32% |
| Both, repeated | 461, 627, 660 | 5.051, 6.564, 7.479 | 91 | -33% |
| Both, 4 workers | 439, 601, 627 | 4.617, 5.748, 7.103 | 95 | -30% |
| Both, temp folder on D: | 380, 442, 622 | 4.35, 5.368, 7.234 | 86 | -37% |
| Both, temp folder on D:, 4 workers | 455, 596, 609 | 5.293, 7.029, 7.18 | 85 | -37% |
| Both, git without its launcher | 388, 424, 559 | 5.195, 5.677, 7.318 | 75 | -45% |
| Both, git without its launcher, temp folder on D: | 375, 493, 497 | 5.349, 7.083, 7.028 | 70 | -48% |
| Both, git without its launcher, temp folder on D:, 4 workers | 310, 498, 517 | 4.2, 7.092, 7.469 | 70 | -48% |

"Both" means the remembered git folder and the copied template repo. The template repo alone cannot be judged, because `format:check` was unusually slow in two of its three jobs. On top of the remembered folder it saves about 9 to 16%.

CI took over "Both, git without its launcher".

### Copied sample tasks

By then 161 test files had been added, and on main the slowest job took 10 to 13 minutes and the Linux jobs 7 to 10 (runs 52090404146, 52029670343 and 51318782869). Many tests built the same task again before they checked one thing.

One full run of the same 4965 tests on a 16-core Linux machine, before and after those tests got a copy of a task built once per file:

| | Built for every test | Copied |
|---|---|---|
| Whole run | 93 s | 73 s |
| Times of all test files added up | 1280 s | 988 s |
| `lw.mjs` runs started by the tests | 15,655 | 11,205 |
| Each test in `lw-whole-branch-go-back.test.ts` | 3.2 to 3.6 s | 1.6 to 1.8 s |

A copy took about 4 ms there and one `lw.mjs` command about 44 ms. These are single runs on a machine with other load, so read them as a rough size. The CI job times below include this change and the split into more jobs, so its own effect there is not known.

Most of the `lw.mjs` runs that still repeat are the steps a test checks, such as the same commands on two layouts of one task; a copy would take the check away.

### Three Windows jobs and two Linux jobs

Time of a whole job in s with the copied sample tasks and 15 test jobs per CI run, setup included, not corrected for machine speed. Each cell lists the three runs in the same order:

| Job | Shard 1 | Shard 2 | Shard 3 |
|---|---|---|---|
| Windows, Node 22.14 | 477, 431, 441 | 362, 315, 394 | 450, 342, 326 |
| Windows, Node 24 | 300, 405, 407 | 298, 363, 409 | 361, 276, 369 |
| Windows, Node 26 | 308, 413, 376 | 321, 414, 360 | 245, 305, 249 |
| Linux, Node 22.14 | 202, 155, 212 | 212, 240, 225 | |
| Linux, Node 24 | 193, 208, 196 | 249, 172, 210 | |
| Linux, Node 26 | 206, 209, 249 | 244, 209, 262 | |

The slowest job took 477, 431 and 441 s, and the Linux jobs 155 to 262 s.

## How the times were measured

GitHub deletes job logs after a while, so this page keeps the numbers.

- **Each change on its own:** a temporary branch held one extra workflow that ran the suite once per variant and repeat (runs 51225058268 and 51225617250). GitHub shows every test suite job of these runs as failed: one test, the one that runs `format:check`, tripped on the unformatted benchmark file `exp/micro.mjs` on that branch. The timings still cover the whole suite.
- **Single program starts and copies:** run 51225340291 on the same branch.
- **Whole jobs, after:** a second temporary branch held the finished change and a trigger that ran `ci.yml` on it. Run 51231858363 ran three times on the same commit. All 27 jobs passed, each Windows half ran 170 or 169 of the 339 test files, and no job printed the notice about a missing `git.exe`.
- **Whole jobs, before:** two ordinary CI runs on `main` (51181163332 and 51223106710).
- **Three Windows jobs and two Linux jobs:** a third temporary branch, set up the same way. Run 52107074116 ran three times on the same commit, and all 45 jobs passed.

None of these branches was merged.

Machine speed differs a lot between Windows runners: the same code took from 478 to 769 s. `format:check` does the same work in every job, so its time shows how fast that machine is. The vitest time divided by it gives a ratio that can be compared between jobs. With three runs per variant, treat a difference of a few percent as noise.

To compare a later change, run the old and the new code on the same Node version, at least three times each, and compare the ratios.

## Why four Windows jobs and two Linux jobs

`vitest --shard` splits the files by a hash of their path, not by how long they take. Simulated with the file times from before the changes above:

| Jobs | Test time per job, s |
|---|---|
| 2 | 430, 434 |
| 3 | 319, 310, 235 |
| 4 | 232, 198, 262, 171 |

Two Windows halves were enough at first. With the suite grown, three Windows jobs and two Linux jobs still left the slowest job at 7 to 8 minutes (timings above), close to the limit of 8 minutes and with no room for new tests. A fourth Windows job should bring it to about 6 to 6.5 minutes (an estimate, not measured). That is 18 test jobs per CI run; the free GitHub plan runs 20 jobs at once, across all repositories of the account. Every extra job repeats the setup, so each one shortens the wait less than the one before.

Every job also runs the type and formatting checks. That repeats about 10 s and keeps one list of steps for all jobs.

The step that runs the tests uses `shell: bash`. PowerShell, the default on Windows, may drop the `--` in `npm test -- --shard=1/4` (not checked); every job would then run every file without an error.

Git's bash on the Windows runner already puts `ucrt64/bin`, the folder of the real `git.exe`, first on its own PATH (seen in run 51225340291). So `shell: bash` alone may already skip the launcher. The PATH step stays because it does not depend on the shell, and it prints a notice when `git.exe` moves.

## How CI watches its speed

After each CI run, `.github/workflows/ci-times.yml` runs `scripts/ci-times.mjs`. The run summary of that workflow names the slowest job, the slowest test files from the job logs, and whether the slowest job is over 8 minutes. When it was over 8 minutes in each of the last 3 CI runs of pushes to main, the script opens one issue, or updates the one it opened while that is open. A slow run never fails CI.

- It is a workflow of its own: only it may write issues, and `publish.yml` requires the whole CI workflow to succeed before staging, so a failing report job inside `ci.yml` would hold back a release.
- It runs the script of the main branch, never code from a pull request.
- Rejected: a report only, because it helps only someone who opens the run page; failing CI over the limit, because GitHub's machines differ too much in speed; a written rule only, because it depends on every agent following it.

## Rejected options

- **More jobs.** The gain per extra job shrinks, while each one repeats the setup and takes one of the 20 places. With 18 test jobs, one CI run and the other checks of a pull request already fill all 20.
- **Fewer jobs.** With 15, the slowest job stays close to the limit, and overlapping runs would hardly wait less: two such runs do not fit into the 20 places either, and a new push cancels the pull request's older run. With 12, Windows would decide the wait even more.
- **Dividing the files by measured time.** It gains only about 10 s per Windows job over `--shard` and could leave a test file out unnoticed.
- **Sample tasks built once per test run.** It saves only about a tenth more than once per file and ties the test files to a shared setup.
- **Temp folder on D:.** Today the tests' temp folder is on C: and the checkout on D:, so the Windows runs cover loopwright and a project on different drives. With both on D: no test would cover that, to save about 20 s per job.
- **4 workers instead of vitest's default of 3.** No gain, see the timings.
- **`isolate: false`** (vitest reuses a process for several test files). vitest estimates a gain of 11 to 20 s per whole Windows run, about half of that per job after the split; locally the suite took 39 s instead of 41 s. Five tests in `test/helpers.test.ts` fail with it, and process-wide changes such as environment variables could leak from one test file into another.
- **Running loopwright commands in-process.** The tests start the real commands as separate programs, the way agents and hooks run them. In-process calls would no longer check exit codes, input and output, or what one process leaves for the next.

## When to look again

- The time report opens an issue, or one shard is more than 2 minutes slower than the others on every Node version: speed up the slowest test files, or simulate the split again with current file times and add a job.
- There are many more test files: the gain of `isolate: false` grows with their number, because it saves one process start per file.
- The notice about the missing `git.exe` appears in a Windows job: Git for Windows has moved its files, and the step in `ci.yml` needs the new folder.
- GitHub changes the drives, processors or job limits of its runners: measure the temp folder and the number of workers again.
