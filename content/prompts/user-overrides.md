# The user overrules a rule

For the main thread, when the user insists on something a Hewpin rule refuses, whether the rule sits in a skill, a prompt, a hook or the state tool, and whether this file names it or not. The user has the final say.

## Asking

1. Put one warning in the question that asks for the yes: what could go wrong, and a safer way. The request is not yet that yes.
2. With an active task, run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user --aside "override"` before the question: the stop gate lets the question wait, and a wait already there is kept. When it says that this session does not work on the task, leave that task alone: skip steps 3 and 5.
3. After a yes, with an active task, record it before anything else, while the task still waits, so a session that ends here does not lose it: `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" add decision --tag asked --from User <<'HEWPIN_TEXT'`, what the user overruled on the next line, the why on a `reason:` line after it, then `HEWPIN_TEXT`, written and labeled as `{{HEWPIN_HOME}}/prompts/decision-labels.md` says. Done names it in the PR draft. While a Codex review runs in the background, this step and the next wait for its run to end: its check counts a task file change as a change by Codex.
4. Then do it: do not refuse, do not work around it, and do not ask again. The yes covers that one case only; the next time, the rule holds again. A new session whose starting context names the recorded yes goes on here, unless it is already done.
5. Once it is done, or after a no, run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume` if step 2 ran `await-user`. When `resume` prints an `awaitingUser`, the interrupted question is open again: ask it again with the options `context main` prints (a running Codex review has no question).
   When the yes is itself the answer to that question (such as going on without a repro test at the no-repro question, or a commit without git hooks at the commit-failed question), do not ask it again: end both waits as one call, `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume && node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume`.

## Rules

- Never offer an override yourself: a question lists only the safe choices, and the warning comes only when the user asks for more than them.
- Only the main thread overrules a rule. A subagent never does so on its own: it reads the recorded decision in its starting context, and the main thread does itself what the subagent's instructions forbid it.
- Refusals that keep the task records correct stay: input the state tool cannot use (an unknown flag or id), protected entries (a replaced entry, or one a Build worked from) and the order of its records (such as going back before Build began). Say why, and name the way that works.

## Where a rule has its own steps

- A commit that skips git hooks: `hewpin.mjs commit --skip-hooks`, in the commit steps of `hewpin-review` and `hewpin-done`.
- An edit of a locked test in Build or Review: `hewpin.mjs approve-edit`, under "Rules" in `hewpin-build`, which settles another open question first. There `resume` runs before the edit, directly after the yes is recorded.
- A fix without a repro test: the no-repro question in `hewpin-test`.
- A commit on a blocked branch: `{{HEWPIN_HOME}}/prompts/blocked-branch.md`.
- A push or another operation on the remote: `{{HEWPIN_HOME}}/prompts/remote-operations.md`.
