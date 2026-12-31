# Hewpin

[![CI status](https://github.com/xuansontrinh/loopwright/actions/workflows/ci.yml/badge.svg)](https://github.com/xuansontrinh/loopwright/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Stop repeating yourself to your coding agent.**

“Ask before you guess.” “Fix the code, not the test.” “We already agreed on this.” Hewpin installs a workflow in your Git repo that brings assumptions to you, protects acceptance tests and carries decisions into the next session. A separate reviewer checks the work before you decide whether to commit.

[Try one task](#quick-start) · [Play the interactive demo locally](#play-the-demo-locally) · [Read the transcript](docs/assets/demo-session.txt)

![In a fictional team chat, Enter sends “I quit” too soon. Hewpin helps the developer change Enter to insert a new line and Ctrl+Enter to send.](docs/assets/demo.gif)

A fictional 30-second reenactment, not a recording of an agent run.

<details>
<summary>Read the demo as text</summary>

```text
Hewpin · A fictional demonstration

0.00s · Misfire
#engineering · Your manager: Morning, team!
You type “I quit” and press Enter. It sends.
I just wanted a new line. Your manager is typing…

3.40s · Reminders
Me, reminding my coding agent:
  Ask me before you guess.
  Enter means a new line.
  Don’t change the test!
  We already agreed on this.
How many times do I have to say it?

7.10s · Plan
/hewpin-flow Add multiline chat.
It asked before guessing. What should Enter do?
Send the message or Insert a new line? You choose the latter.
Decision saved. Enter → New line · Ctrl+Enter → Send

11.40s · Locked test
Test failed · Expected: new line. Received: send.
Enter still sends. My agent tried to change the test.
Blocked · test locked · Fix the code, not the test.
✓ Test passed · Enter inserts a new line. Code fixed. Same test.

16.50s · New chat
Here I go again… You start to type “Remember, Enter should…”
You erase it and run /hewpin-flow instead.
Multiline chat · Enter → New line · Ctrl+Enter → Send
Built · tests passing → Next: Review
Pick up exactly where you left off.

22.00s · Payoff
Enter starts a second line. Ctrl+Enter sends both together:
  I quit
  using tabs. Spaces it is.
Someone reacts with a pair of eyes.

Hewpin · Stop repeating yourself to your coding agent.
```

</details>

## Why

**Pick up exactly where you left off.** Start a fresh session in the same repo and run the flow again, without a new goal. Hewpin reads the local task record in `.hewpin/tasks/`. The agent gets the goal, relevant decisions, progress and next action or open question, not a replay of the chat or the whole task history. Context restore uses the same focused starting context after a long conversation gets shortened. It can’t recall a decision that never made it to disk.

| What you keep typing | What Hewpin does |
|---|---|
| “Ask me first.” | Plan surfaces assumptions while changing your mind still costs a sentence, not a rewrite. |
| “That test was right.” | A separate tester writes acceptance tests. During Build a hook blocks supported edits to locked tests. |
| “Check more than the happy path.” | An independent reviewer checks the change against the plan and runs the repo’s checks. |
| “What’s left?” | Open the task file in your editor. Keep the record for later or discard the completed file and its folder. |

### Play the demo locally

From the Hewpin checkout with Node 22.14 or later, run `node scripts/demo-pages.mjs` and open `demo-site/index.html` in a browser. Choose a chapter to play it, drag to pause or switch to reduced motion. No server or install needed.

## Quick start

You need Node 22.14 or later, npm, Bash, Git 2.36+ and a signed-in [coding tool](docs/support.md). This creates a fresh Git repository. Hewpin isn’t published yet: start in a Hewpin source checkout, not a project with loopwright installed. Already using loopwright? [Preview the migration](docs/installation.md#migrate-from-loopwright).

```bash
npm ci --ignore-scripts && npm run build || exit 1
HEWPIN_CLI="$PWD/dist/cli.js"
hewpin() { node "$HEWPIN_CLI" "$@"; }
repo=$(mktemp -d) && cd "$repo" && git init -q -b try-chat || exit 1
hewpin init && git add .agents .claude .codex .pi || exit 1
git -c user.name=Demo -c user.email=demo@example.com commit -qm 'Install Hewpin locally' || exit 1
```

Open your tool in that new folder. Use this prompt in **Claude Code**:

```text
/hewpin-flow Add chat.mjs exporting actionFor(key, ctrlKey) for multiline chat. Test Enter, Ctrl+Enter and ordinary keys with node --test.
```

- **pi 1.11.0+**: start at the repo root, trust the project and use `/skill:hewpin-flow` with the same goal. You need a compatible helper extension (tested with TaskCrew).
- **Codex (work in progress)**: trust the project, approve hooks via `/hooks` and use `$hewpin-flow`. A whole task hasn’t been verified in Codex.

Confirm the goal and agree on `newline` for Enter, `send` for Ctrl+Enter and `ignore` for other keys. Choose the standard tier to see the separate tester. Approve the plan and continue through Review and Done. You can decline the commit. Run `node --test` yourself: look for passing tests for all three cases, not just an exit code of zero. Inspect `chat.mjs` and the review in `.hewpin/tasks/completed/`. These are expected results, not a transcript of an end-to-end run.

**What changed?** The installer adds skills, helpers and protections under `.agents/`, `.claude/`, `.codex/` and `.pi/`. Local settings and tasks live in `.hewpin/`. It never edits your `AGENTS.md`, `CLAUDE.md` or root `.gitignore`.

**Undo:** quit the tool and run `hewpin uninstall` in the same shell and folder. It keeps edited files, tasks and configuration. The example commit stays in the scratch repo. See [installation and removal](docs/installation.md) for the file list and other options.

## How it works

1. **Plan**: the agent restates your goal, reads your repo and asks what it cannot know. Work beyond your goal is kept or saved as a stub for later, your choice. You confirm the plan.
2. **Test**: a tester writes and locks acceptance tests from the plan before implementation. Small feature tasks skip this stage; even small fixes get a test that reproduces the bug.
3. **Build**: an implementer makes those tests pass. If the expected behavior really needs to change, you decide whether to go back.
4. **Review**: a separate reviewer runs your checks and reports what it can prove. Problems that normal use would run into go back to Build; you pick which minor findings to fix.
5. **Done**: the agent suggests lessons for your `AGENTS.md` and drafts the commit message. You approve each one, then the commit.

Each task's goal, decisions and review log live in `.hewpin/tasks/<date>-<HH-MM>-<title>.md` and the folder next to it. You can [pause a task](docs/workflow.md#pausing-a-task) and continue it later, and closed tasks move to `tasks/completed/`. [Workflow in detail](docs/workflow.md) has the charts, the path for large tasks and every point where Hewpin waits for you.

### What real changes looked like

**[loopwright, before the rename](https://github.com/xuansontrinh/loopwright/pull/312)** — What if resuming a task can’t restore its stash? In a scratch repo, a failed restore replaced a second draft with the first, staged one. The fix checks whether the entire restore will fit before writing. The same reproduction kept the second draft. That’s a risk reproduced in a test, not a report of someone losing work.

**[TaskCrew](https://github.com/xuansontrinh/pi-extensions/commit/470b35a)** — Can cleanup delete an old helper session if its parent has stopped? The helper might still be writing. The tests cover the child outliving its parent, and the cleanup code keeps the session when it can’t tell whether the process has exited.

### Commands

Run a single stage, or the whole loop with `flow`. `flow`, `fix`, `triage` and `explore` start only when you type them. In Codex, use `$` instead of `/`; in pi, write `/skill:hewpin-flow`, and the other skills the same way.

| Command | Does |
|---|---|
| `/hewpin-flow` | Run or resume the whole loop, stopping wherever you must decide |
| `/hewpin-fix` | Fix a bug: a repro test is locked first, then the root cause is fixed |
| `/hewpin-triage` | Choose what to work on: suggests which issues matter most and which belong together |
| `/hewpin-park` | Capture work found mid-task as a startable stub, without growing the current task |
| `/hewpin-explore` | Understand an unfamiliar codebase: a verified walkthrough, written under `.hewpin/` |
| `/hewpin-tidy` | Clean up `AGENTS.md`, `CLAUDE.md` and the docs they link: you approve each change from one list |
| `/hewpin-plan` | Plan stage |
| `/hewpin-test` | Test stage |
| `/hewpin-build` | Build stage |
| `/hewpin-review` | Review stage |
| `/hewpin-done` | Done stage |

## How it compares

If you already have a plan from [Superpowers](https://github.com/obra/superpowers), [Spec Kit](https://github.com/github/spec-kit) or [OpenSpec](https://github.com/Fission-AI/OpenSpec), bring it as input. Hewpin focuses on what happens after you make a decision: who tests it, who implements it, who checks the result and how the next session finds it. You don’t need a permanent spec or a strict test-first practice.

[Compare all five workflows, including GSD](docs/comparison.md), or check [what Hewpin can enforce](docs/enforcement.md). The edit guard doesn’t block shell writes; Review checks locked files again. The stop gate warns and lets a session end after three blocks.

## FAQ

### Does it work in a repo I already have?

Yes. Plan first restates your goal, then reads your repo before it asks you about the code, and follows the repo's conventions and check commands. A session that uses no Hewpin command is left alone. If the codebase is new to you, `/hewpin-explore` writes a verified walkthrough of it.

### What does it cost in time and tokens?

Expect more questions, time and tokens than a direct edit. For a typo, skip the workflow. For a change that spans sessions or could lose someone’s work, I’d rather settle the risky decisions early and pay for a separate review. The [effort profile](docs/configuration.md#effort-profiles) controls how much effort helpers spend, not a guaranteed saving.

### Will it commit or push without asking?

No. It commits only after you approve, and by default only on a [working branch](docs/configuration.md#where-commits-are-made). It pushes, opens a PR or changes anything else on your remote only when you ask and say yes.

### Can I overrule a rule?

Yes, you have the final say. Insist on something a rule refuses, and the agent gives one warning: what could go wrong and a safer way. After your yes, it does what you chose.

### Which coding tools does it work with?

It is tested on Claude Code and used on real tasks in pi, and Codex support is work in progress. [Support by tool](docs/support.md) says what works in each and how to start.

### How do I remove it?

Run `hewpin uninstall` in the repo, or `hewpin uninstall --global` for a global install. [Update and uninstall](docs/installation.md#update-and-uninstall) says what it removes and what it keeps.

## Support

Tested on Claude Code and used on real tasks in pi. Codex support is work in progress. See [Support by tool](docs/support.md).

## Learn more

- [Installation](docs/installation.md): local build, migration and recovery, flags, files written, update, uninstall, worktrees.
- [Configuration](docs/configuration.md): models (also for one task only), fix rounds, cross-agent review, effort profiles (`lean`, `balanced`, `thorough`, `deep`; set with `--profile`).
- [Support by tool](docs/support.md): what works in Claude Code, Codex and pi, and how to start in pi.
- [Workflow in detail](docs/workflow.md): the full flow with charts: slices, the Plan and Review stages, and where it waits for you.
- [Enforcement and its limits](docs/enforcement.md): what the hooks block, and what they cannot.
- [Start a role from another tool](docs/headless-launch.md): the permission rules for running one role headless with `claude -p --agent`, launches on Codex and pi (WIP), and how to see denied calls.
- [Dogfood checklist](docs/dogfood-checklist.md): a manual end-to-end test run.

## Contributing

See [CLAUDE.md](CLAUDE.md) for the project layout and conventions, [writing documentation guidelines](docs/writing-documentation-guidelines.md) before editing docs, and [Releasing](docs/releasing.md) for maintainers.

## License

MIT
