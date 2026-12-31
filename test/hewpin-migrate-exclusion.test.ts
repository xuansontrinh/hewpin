import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { addWorktree } from './checkout-name-helpers.js';
import { repoPath, runCli } from './helpers.js';
import { legacyInstall, migrate, newTask, oldTask, snapshot, text } from './hewpin-migrate-fixtures.js';
import { faultEnv, inject, settings } from './hewpin-migrate-runs.js';
import { write } from './hooks/pause-change-fixtures.js';

async function whileRunning(cwd: string, home: string, global: boolean, restoring: boolean, compete: () => void) {
  const release = join(mkdtempSync(join(tmpdir(), 'migration-')), 'release');
  const path = join(global ? home : cwd, settings);
  const child = spawn(process.execPath, [repoPath('dist/cli.js'), 'migrate', ...(global ? ['--global'] : [])], {
    cwd,
    env: { ...process.env, HOME: home, USERPROFILE: home, ...faultEnv({ action: 'pause', path, release, restoring }) },
  });
  const closed = once(child, 'close');
  child.stdin.end('y\n');
  child.stdout.resume();
  let stderr = '';
  try {
    await new Promise<void>((ready, reject) => {
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
        if (stderr.includes('Injected pause\n')) ready();
      });
      closed.then(() => reject(new Error(`First CLI exited before the pause: ${stderr}`)), reject);
    });
    compete();
  } finally {
    writeFileSync(release, 'resume');
    await closed;
  }
  if (!restoring) expect(child.exitCode, stderr).toBe(0);
}

it.each(['repository migration', 'repository recovery', 'global migration'])(
  'refuses a second run without offering recovery or changing the live %s',
  async (phase) => {
    const global = phase === 'global migration';
    const restoring = phase === 'repository recovery';
    const run = legacyInstall('both');
    const { repo, home } = run;
    const linked = addWorktree(repo, 'other work', 'other');
    write(linked, oldTask, text);
    if (restoring) expect(inject(run, { action: 'kill', path: settings }).exitCode).not.toBe(0);
    const roots = [repo, linked, join(repo, '.git'), home];
    await whileRunning(repo, home, global, restoring, () => {
      const before = snapshot(...roots);
      const result = runCli(linked, ['migrate', ...(global ? ['--global'] : [])], { home, input: 'y\n' });
      const output = result.stdout + result.stderr;
      expect(result.exitCode, output.slice(-350)).not.toBe(0);
      expect(output).toMatch(/running|in progress|active|busy|another process|locked/i);
      expect(output).not.toMatch(/\[y\/n\]|\(y\/n\)|recover\?/i);
      expect(snapshot(...roots)).toEqual(before);
    });
    if (restoring && existsSync(join(linked, oldTask))) migrate(linked, home);
    expect(readFileSync(join(global ? home : repo, settings), 'utf8')).toContain('hewpin/hooks/guard-locked-tests.mjs');
    expect(readFileSync(join(linked, global ? oldTask : newTask), 'utf8')).toBe(text);
  },
);

it('allows an independent global migration while the repository is busy', async () => {
  const { repo, home } = legacyInstall('both');
  await whileRunning(repo, home, false, false, () => {
    const before = snapshot(repo, join(repo, '.git'));
    migrate(repo, home, '--global');
    expect(snapshot(repo, join(repo, '.git'))).toEqual(before);
  });
  for (const root of [repo, home])
    expect(readFileSync(join(root, settings), 'utf8')).toContain('hewpin/hooks/guard-locked-tests.mjs');
});
