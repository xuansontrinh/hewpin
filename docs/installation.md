# Installation reference

These commands use the local `hewpin` function from the [quick start](../README.md#quick-start) in the same shell. Use a fresh repository or an isolated home for this preview. Do not install over loopwright.

```bash
hewpin init            # into the current git repo (commit the result to share it)
hewpin init --global   # into your user directories instead
hewpin update          # refresh installed files to this version
hewpin uninstall       # remove installed files
```

Requires Node >= 22.14. Repo mode needs a git repository; `--global` does not. Putting back the stash of a [paused task](workflow.md#pausing-a-task) needs git 2.38 or later; with an older git the stash is kept and you get the command that applies it.

## Flags

| Flag | Effect |
|---|---|
| `--global` | Install into your home directory instead of the repo. Shows the planned changes and asks before touching user config. |
| `--no-hook` | Skip hook wiring and the pi extension. Skills still work but nothing is enforced. Protections an earlier install added stay. |
| `--no-symlink` | Do not create the `.claude/skills` symlink. |
| `--profile <name>` | Effort profile of the helper agents: `lean`, `balanced` (default), `thorough` or `deep`. `update` keeps the recorded profile; running `init` again without the flag goes back to `balanced`. See [effort profiles](configuration.md#effort-profiles). |
| `--dry-run` | Show what would change without writing. |
| `--force` | Overwrite conflicts and skip confirmation prompts. |
| `-v`, `--version` / `-h`, `--help` | Print version / help. |

## What gets written

Repo install:

- `.agents/skills/hewpin-{flow,fix,triage,park,explore,tidy,plan,test,build,review,done}/SKILL.md` (`flow`, `fix`, `triage` and `explore` also with `agents/openai.yaml`, which keeps Codex from starting them by itself), and `.claude/skills` as a symlink to `../.agents/skills` (existing directories or other symlinks are prompted about unless `--force`)
- `.claude/agents/hewpin-<role>.md` and `.codex/agents/hewpin-<role>.toml` for `scout`, `tester`, `implementer`, `reviewer`
- for pi: `.pi/agents/hewpin-<role>.md` for the same roles, and `.pi/extensions/hewpin/` with Hewpin's protections (unless `--no-hook`); pi reads the skills from `.agents/skills/`
- `.agents/hewpin/` with `hooks/`, `prompts/reviewer.md`, `prompts/standards.md`, `prompts/glossary.md`, `prompts/user-messages.md`, `prompts/decision-labels.md`, `prompts/commit-and-pr.md`, `prompts/blocked-branch.md`, `prompts/remote-operations.md`, `prompts/user-overrides.md`, `prompts/pi-sessions.md`, `prompts/instruction-files.md`, `schemas/verdict.json`
- hook wiring (unless `--no-hook`): entries in `.claude/settings.json`, and a `# BEGIN hewpin` ... `# END hewpin` block in `.codex/config.toml`
- `.hewpin/` in the main worktree with its own `.gitignore` (`*`), `config.json`, `manifest.json`, `tasks/` (a file and a folder per task), `state/`

If `.claude/skills/` already holds files, `init` asks whether to merge them into `.agents/skills/` (`--force` merges). A merge never overwrites or deletes a skill whose content differs between the two folders: `init` keeps `.claude/skills/` as a directory, skips the symlink and names the differing skills. Keep one version of each, then run `hewpin init` again.

On Windows, creating the symlink needs Developer Mode or an administrator terminal. Without either, `init` warns, leaves `.claude/skills/` as it was, and still installs hooks and the manifest. Run `hewpin update` once symlinks work.

In a repo without `.hewpin/` (a global install, or a fresh clone, since `.hewpin/` ignores itself), the first task start creates it: `.gitignore`, `tasks/`, `state/` and a `config.json` seeded from `~/.config/hewpin/config.json` if that exists, else the defaults.

Global install writes the equivalents to `~/.agents/skills`, `~/.claude/skills` (copies, not a symlink), `~/.claude/agents`, `~/.codex/agents`, `~/.pi/agent/agents`, `~/.pi/agent/extensions/hewpin`, `~/.claude/settings.json`, `~/.codex/config.toml`, and `~/.config/hewpin/` (hooks, prompts, schemas, `manifest.json`). It does not create `~/.config/hewpin/config.json`; that file is optional (see Configuration).

## Update and uninstall

- `update` re-applies the current version using the manifest. A file you edited is kept (with a warning), not overwritten. It reuses the `--no-hook`/`--no-symlink` choices recorded at `init` unless you pass them again. `update` and `init` also delete files that the manifest lists from an earlier version and this version no longer ships, and the folders that leave empty. A listed file you edited is asked about first like an overwrite and, if you keep it, stays in the manifest; `--dry-run` only reports it. Files the manifest never listed are never touched.
- `uninstall` removes only manifest files whose content still matches what was installed, plus Hewpin's own hook entries and Codex block (from the manifest's records and always from the target's `.claude/settings.json` and `.codex/config.toml`). Modified files are kept. `.claude/settings.json` and `.codex/config.toml` are never deleted, only cleaned of Hewpin entries. `.hewpin/tasks/` and config are never touched.
- A pi that is already open keeps running the extension it loaded, and `/new` and `/reload` do not replace it or unload it. Quit pi and start it again after an `update` (or a repeated `init`) that changed or removed files of the extension, and after an `uninstall` that removed them; each of these prints a warning that says so.
- Both accept `--global`, `--dry-run` and `--force` (`--force` skips confirmation prompts; for `update` it also overwrites, and deletes when no longer shipped, files you edited).

## What Hewpin never touches

- `AGENTS.md` and `CLAUDE.md`: `init` never edits them. The Done stage may propose edits, applied only with your approval (if `CLAUDE.md` lacks `@AGENTS.md` it proposes the import rather than duplicating content).
- Your `.gitignore`: `.hewpin/` ignores itself.
- Your remote: the agent makes a local commit only after you approve it, and pushes, opens a PR or changes anything else on the remote only when you ask and say yes.
- Anything under `.hewpin/tasks/` on update or uninstall.

## Worktrees

Each worktree keeps its own tasks and state in its own `.hewpin/` (`tasks/` and `state/`), so one task can run per worktree, each in its own session. All worktrees read `config.json` from the main checkout. Deleting a worktree deletes its tasks, so run `hewpin.mjs carry` first to move its parked stubs to the main checkout (the Done stage offers it). See [Workflow](workflow.md#running-tasks-in-parallel-worktrees) for how a session hands a new goal to a new worktree.

Tasks written before this layout sit in the main checkout and name their worktree in the header. `hewpin.mjs tasks` lists them as older layout (or worktree gone); `hewpin.mjs adopt <task>` in that worktree copies the task and its state in, and marks the original `status: moved`, which moves it to `tasks/completed/`. No task is adopted or deleted automatically.

The first `update` in a linked worktree inherits the install options from the main checkout's `.hewpin/manifest.json`. Both `init` and `update` record the linked worktree's own options and file hashes in its ignored `.hewpin/worktree-install.json`. Later updates reuse those options. Changing the profile or uninstalling in one checkout leaves the others alone.

A new worktree has no repo-mode install unless the files are committed: `hewpin.mjs worktree` flags that, and the skill prints `hewpin update` to run in the new folder. `git worktree remove` refuses to remove a worktree that contains untracked, non-ignored files; `.hewpin/` ignores itself so it does not trigger that, but your own stray files can.
