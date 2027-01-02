# Hewpin

[![CI status](https://github.com/xuansontrinh/hewpin/actions/workflows/ci.yml/badge.svg)](https://github.com/xuansontrinh/hewpin/actions/workflows/ci.yml) [![npm version](https://img.shields.io/npm/v/hewpin)](https://www.npmjs.com/package/hewpin) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Stop repeating yourself to your coding agent.**

Hewpin gives your coding agent a workflow for planning, testing and reviewing changes in a Git repo. You decide how the code should behave. Hewpin saves those decisions and your progress locally so you can continue in a fresh session.

Tested on Claude Code and used on real tasks in pi. Codex support is work in progress. [Check tool support](docs/support.md).

[Quick start](#quick-start) · [Play the interactive demo](https://xuansontrinh.github.io/hewpin/) · [How it works](#how-it-works)

![In a fictional team chat, Enter sends “I quit” too soon. Hewpin helps the developer change Enter to insert a new line and Ctrl+Enter to send.](docs/assets/demo.gif)

A fictional 30-second demo.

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

| What you keep telling your agent | How Hewpin helps |
|---|---|
| “Ask me before you guess.” | The agent checks the repo first, then asks you about decisions the code can’t answer. |
| “That test was right.” | Hewpin locks agreed acceptance tests so the implementer can’t change them with supported editing tools. |
| “We already decided this.” | A new session starts with the decisions and progress saved for the task. |
| “Did you try the other cases?” | A separate reviewer checks the change against the plan and runs your project’s checks. |

## Quick start

In an existing Git repo, you’ll need Node 22.14 or later, npm, Bash, Git 2.36+ and a signed-in [coding tool](docs/support.md).

Prefer a fresh repo? [Try the chat example](docs/try-chat.md). Already using loopwright? [Migrate first](docs/installation.md#migrate-from-loopwright).

### 1. Install in your repo

From the root of your repo, preview the files Hewpin will add.

```bash
npx hewpin init --dry-run
```

If the preview looks right, install in the same folder.

```bash
npx hewpin init
```

### 2. Start a task

Start or restart your coding tool in that folder. In Claude Code, type `/hewpin-flow` followed by a change you want to make. For example, in a chat app you could ask for multiline messages.

```text
/hewpin-flow Add multiline support to the chat input.
```

- **pi 1.11.0+** — Trust the project, set up a [compatible helper extension](docs/support.md#pi) and use `/skill:hewpin-flow`.
- **Codex (work in progress)** — Trust the project, approve hooks via `/hooks` and use `$hewpin-flow`. A full task is still unverified in [Codex](docs/support.md#codex).

### 3. Agree on the behavior and check the result

Before approving the plan, specify that Enter inserts a new line and Ctrl+Enter sends the message. After review, try both shortcuts, inspect the diff and confirm the tests pass before deciding whether to commit.

### Resume a task

To continue an unfinished task, start a fresh session in the same folder and run `/hewpin-flow` without a goal. Hewpin reads your saved decisions, progress and next step or open question from `.hewpin/tasks/`. It can’t recover details that stayed only in the chat.

## How it works

Small features can skip the separate Test stage. Bug fixes start with a test that reproduces the problem. Review can send work back for another pass.

```mermaid
flowchart LR
    plan[Plan] --> test[Test]
    test --> build[Build]
    build --> review{Review}
    review -->|Needs fixes| build
    review -->|Passed| done[Done]
    plan -.->|Small feature| build
```

1. **Plan** — The agent restates your goal and checks the repo. You approve the plan and can save extra work as a stub for later.
2. **Test** — A tester turns your decisions into acceptance tests and locks them. For the chat change, those tests cover both shortcuts.
3. **Build** — An implementer makes the tests pass. If the expected behavior needs to change, you decide whether to revisit the plan.
4. **Review** — An independent reviewer runs your checks. Problems that affect normal use go back to Build. You choose which minor findings to fix.
5. **Done** — You decide whether to save lessons in `AGENTS.md` and whether to commit the change.

For large changes, each piece goes through Test, Build and Review before a final review of the whole branch. [See the detailed workflow](docs/workflow.md) or [learn how to pause a task](docs/workflow.md#pausing-a-task).

### Commands

| Command | When to use it |
|---|---|
| `/hewpin-flow` | Start a task with a goal or resume one without a goal. |
| `/hewpin-fix` | Report a bug so the agent can reproduce it and fix the root cause. |

<details>
<summary>More commands and individual stages</summary>

`flow`, `fix`, `triage` and `explore` start only when you type them. Use the same command names with `/skill:` in pi or `$` in Codex.

| Command | When to use it |
|---|---|
| `/hewpin-explore` | Get a verified walkthrough of an unfamiliar repo. |
| `/hewpin-triage` | Decide which issues to tackle first. |
| `/hewpin-park` | Save a follow-up without expanding the current task. |
| `/hewpin-tidy` | Review proposed edits to project instructions and linked docs. |
| `/hewpin-plan` | Agree on the goal and checks. |
| `/hewpin-test` | Write acceptance tests. |
| `/hewpin-build` | Implement the plan. |
| `/hewpin-review` | Check the implementation against the plan. |
| `/hewpin-done` | Finish the task and review the proposed commit. |

</details>

## How it compares

Already have a plan from [Superpowers](https://github.com/obra/superpowers), [Spec Kit](https://github.com/github/spec-kit) or [OpenSpec](https://github.com/Fission-AI/OpenSpec)? Bring it to Hewpin. Separate agents can turn your decisions into tests, implement the change and check the result. [Compare workflows](docs/comparison.md).

## FAQ

### Does it work in an existing repo?

Yes. The agent restates your goal, then reads your repo before it asks you about the code. It follows your conventions and check commands. If you’re new to the project, start with `/hewpin-explore`.

### What does it cost in time and tokens?

Questions, tests and a separate review take more time and tokens than a direct edit. For a typo, skip the workflow. For larger tasks, [choose how much effort helpers spend](docs/configuration.md#effort-profiles).

### Will it commit or push without asking?

No. Hewpin commits only with your approval, by default on a [working branch](docs/configuration.md#where-commits-are-made). It pushes, opens a PR or changes anything else on your remote only when you ask and say yes.

### Can I overrule a rule?

You have the final say. If you insist on an action a rule refuses, the agent warns you about the risk and suggests a safer option. Confirm to proceed in that case.

### What can Hewpin enforce?

During Build, hooks block supported edits to locked tests. Shell commands can still change those files, so Review checks them again. A session can end after three blocked attempts. [See the limits of enforcement](docs/enforcement.md).

### What does installation change?

The installer adds skills, helpers and protections under `.agents/`, `.claude/`, `.codex/` and `.pi/`. It never edits your `AGENTS.md`, `CLAUDE.md` or root `.gitignore`. Find each task in `.hewpin/tasks/<date>-<HH-MM>-<title>.md` and the folder beside it. Sessions that use no Hewpin commands are left alone.

### How do I remove it?

Quit your coding tool and run `npx hewpin uninstall` at the repo root. It keeps edited files, tasks and configuration. [Update and uninstall](docs/installation.md#update-and-uninstall) covers global installs too.

## Learn more

- [Installation](docs/installation.md) covers setup, migration and removal.
- [Tool support](docs/support.md) lists requirements for each coding agent.
- [Workflow](docs/workflow.md) explains when Hewpin waits for you and how to resume.
- [Configuration](docs/configuration.md) covers models, effort and review settings.
- [Enforcement](docs/enforcement.md) explains what hooks can block and what Review checks.
- [Examples from real projects](docs/examples.md) show how tests capture edge cases.
- [The headless launch guide](docs/headless-launch.md) explains how to run one role from another tool, including pi (WIP).
- [Changelog](https://github.com/xuansontrinh/hewpin/blob/main/CHANGELOG.md) lists changes by release.

## Contributing

[Build the local command](docs/installation.md#build-the-local-command), then see the [project guide](CLAUDE.md), [documentation guidelines](docs/writing-documentation-guidelines.md) and [manual test checklist](docs/dogfood-checklist.md).

## License

MIT
