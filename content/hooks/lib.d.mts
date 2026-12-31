// Types for the lib.mjs exports that src/ imports.
export function git(cwd: string, args: string[]): string;

export function gitTopLevel(cwd: string): string;

export function mainWorktreeRoot(cwd: string): string;

export const WORKTREE_INSTALL: string;
