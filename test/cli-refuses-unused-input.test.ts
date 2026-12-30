import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTempGitRepo, runCli } from './helpers.js';

describe('installer refuses input it would ignore', () => {
  it('a word after the command is named and nothing is written', () => {
    const repo = createTempGitRepo();
    const before = readdirSync(repo);
    const r = runCli(repo, ['init', '--dry-run', 'extra']);
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain('Unused argument: extra');
    expect(readdirSync(repo)).toEqual(before);
  });

  const flags = [['--profile', 'lean'], ['--no-hook'], ['--no-symlink']];
  it.each([
    ...flags.map((args) => ['uninstall', ...args]),
    ...[...flags, ['--force']].map((args) => ['migrate', ...args]),
  ])('%s %s names the flag and removes nothing', (command, name, ...values) => {
    const repo = createTempGitRepo();
    expect(runCli(repo, ['init']).exitCode).toBe(0);
    const before = readdirSync(join(repo, '.claude'), { recursive: true });
    const r = runCli(repo, [command, name, ...values]);
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain(name);
    expect(existsSync(join(repo, '.hewpin'))).toBe(true);
    expect(readdirSync(join(repo, '.claude'), { recursive: true })).toEqual(before);
  });
});
