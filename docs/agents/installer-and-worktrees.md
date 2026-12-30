# Installer and worktrees

- To run a loopwright task in a separate worktree, create it with `lw.mjs worktree`, then start a new session in the worktree (it prints the command); never work in it by path from another session, and never create or enter it with Claude Code's `EnterWorktree`. `lw.mjs`, the stop gate and context restore act on the session folder's `.loopwright/`, which holds that worktree's own tasks and state.
- The repo-mode `update` in this checkout also writes `.codex/` and `.pi/`, which are not tracked here; delete them before committing.
- Run `update` in a new linked worktree to inherit the main checkout's install options. `init` uses its own flags instead. Both record the options and hashes in that worktree's `.hewpin/worktree-install.json`.
- The manifest does not say what a repo checkout holds: a clone with a committed install has none, and a new linked worktree can lack files the main checkout lists. Code that asks whether something is already installed there looks at the disk; a global install can also trust its manifest.
- Relative imports in `src/` use `.js` extensions. No runtime deps (dev only).
- `update` and `init` delete a file the previous manifest lists that this version no longer ships (an edited one only after a yes or `--force`): removing a file from `content/` removes it from existing installs too.
- Write user-global config only in `--global` mode. Never delete settings files, `.loopwright/tasks/`, or `AGENTS.md`/`CLAUDE.md` content.
- Sample files for the user to open (layout previews and similar) go in `research/`, which is git-excluded locally via `.git/info/exclude`, not in the session scratchpad.
