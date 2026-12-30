import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { repoPath, runCli } from './helpers.js';
import { migrate, newTask, oldTask, task } from './hewpin-migrate-fixtures.js';
import { checkouts, recoveryCopies } from './hewpin-migrate-runs.js';
import { write } from './hooks/pause-change-fixtures.js';

it('retains a recovery copy of the originals across retries and later edits to the migrated tasks', () => {
  const run = checkouts();
  const { repo, home, linked, saved, migrated } = run;
  migrate(repo, home);
  migrated();
  const findCopies = recoveryCopies(run);
  const copies = new Map<string, Buffer>();
  for (const [original, bytes] of saved) {
    const [copy] = findCopies(bytes);
    expect(copy, `recovery copy of ${original}`).toBeDefined();
    copies.set(copy!, bytes);
  }
  write(repo, newTask, 'After restarting\n');
  const settings = readFileSync(join(repo, '.claude/settings.json'), 'utf8');
  const result = runCli(repo, ['migrate'], { home, input: 'y\n' });
  expect(result.stdout + result.stderr).not.toMatch(/unknown command|uncaught|TypeError/i);
  expect(readFileSync(join(repo, newTask), 'utf8')).toBe('After restarting\n');
  expect(readFileSync(join(linked, newTask))).toEqual(saved.get(join(linked, oldTask)));
  expect(readFileSync(join(repo, '.claude/settings.json'), 'utf8')).toBe(settings);
  for (const [path, bytes] of copies) expect(readFileSync(path).equals(bytes), path).toBe(true);
});

it.each(['failure', 'corruption', 'interruption'])(
  'recovers all checkouts after a mid-migration %s and permits a safe retry',
  (fault) => {
    const run = checkouts();
    const { repo, home, restored, migrated } = run;
    const result = runCli(repo, ['migrate'], {
      home,
      input: 'y\n',
      env: {
        NODE_OPTIONS: `--import=${pathToFileURL(repoPath('test/fixtures/migration-fault.mjs')).href}`,
        MIGRATION_FAULT: fault,
        MIGRATION_TASK: task,
      },
    });
    expect(result.stderr).toContain(`Injected ${fault}`);
    if (fault === 'interruption') {
      expect(result.exitCode).toBe(83);
      return run.retry();
    }
    expect(result.exitCode).not.toBe(0);
    restored();
    migrate(repo, home);
    migrated();
  },
);
