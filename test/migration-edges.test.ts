import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { addWorktree } from './checkout-name-helpers.js';
import { readJson, repoPath, runCli } from './helpers.js';
import { legacyInstall, migrate, newTask, oldTask, snapshot, task, text } from './hewpin-migrate-fixtures.js';
import { checkouts, inject, recoveryCopies, settings } from './hewpin-migrate-runs.js';
import { write } from './hooks/pause-change-fixtures.js';
import { hp, savingTask } from './hooks/hp-save-helpers.js';
import { lockedTask } from './hooks/pause-fixtures.js';

it('keeps a legacy hand fix waiting for Review and names the new skill in the next session', () => {
  const { repo } = savingTask();
  hp(repo, ['await-user', 'the hand fix, then /hewpin-review again']);
  const { home } = legacyInstall('repo', repo);
  migrate(repo, home);
  hp(repo, ['save', 'answer'], 'Working on it.');
  const context = hp(repo, ['context', 'main']);
  expect(context).toContain('the hand fix, then /hewpin-review again');
  expect(context).toContain('follow Setup of the Review skill');
});

it.each(['global tools', 'repository data'])('resumes the locked task after migrating %s first', (first) => {
  const { repo, home } = legacyInstall('global', lockedTask());
  const { task, lockedTests } = JSON.parse(hp(repo, ['status']));
  renameSync(join(repo, '.hewpin'), join(repo, '.loopwright'));
  const tool = join(home, '.config/hewpin/hooks/hewpin.mjs');
  const run = (cwd: string, ...args: string[]) =>
    spawnSync(process.execPath, [tool, ...args], {
      cwd,
      encoding: 'utf8',
      input: 'Another task\n',
      env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex') },
    });
  const global = () => expect(migrate(repo, home, '--global')).toContain('`hewpin migrate`');
  const local = () => expect(migrate(repo, home)).toContain('`hewpin migrate --global`');
  if (first === 'global tools') {
    global();
    const linked = addWorktree(repo, 'empty checkout', 'other');
    const before = snapshot(repo, linked);
    for (const [cwd, ...args] of [
      [repo, 'dir'],
      [repo, 'status'],
      [repo, 'tasks'],
      [repo, 'start', '--force'],
      [repo, 'park', 'Later'],
      [linked, 'start'],
    ]) {
      const blocked = run(cwd, ...args);
      expect(blocked.status).toBe(1);
      expect(blocked.stderr).toContain('`hewpin migrate`');
    }
    expect(snapshot(repo, linked)).toEqual(before);
    local();
  } else {
    local();
    expect(existsSync(tool)).toBe(false);
    global();
  }
  const status = run(repo, 'status');
  expect(status.status, status.stderr).toBe(0);
  expect(JSON.parse(status.stdout)).toMatchObject({ task, lockedTests, stage: 'build' });
  expect(JSON.parse(run(repo, 'check-locks').stdout).ok).toBe(true);
});

it('keeps global model settings and personal hook options across migration and the next update', () => {
  const { repo, home } = legacyInstall('global');
  const model = 'my-reviewer';
  const raw = JSON.stringify({ models: { claude: { reviewer: model } } });
  write(home, '.config/loopwright/config.json', raw);
  const settings = join(home, '.claude/settings.json');
  const claude = readJson(settings);
  claude.hooks.Stop[1].hooks[0].timeout = 20;
  write(home, '.claude/settings.json', JSON.stringify(claude));
  migrate(repo, home, '--global');
  const update = runCli(repo, ['update', '--global'], { home, input: 'y\n' });
  expect(update.exitCode, update.stderr).toBe(0);
  expect(readFileSync(join(home, '.config/hewpin/config.json'), 'utf8')).toBe(raw);
  expect(readFileSync(join(home, '.claude/agents/hewpin-reviewer.md'), 'utf8')).toContain(`model: ${model}`);
  expect(readJson(settings).hooks.Stop[1].hooks[0].timeout).toBe(20);
});

it('does not claim a directory with only unrelated files as task data', () => {
  const { repo, home } = legacyInstall('global');
  write(repo, '.loopwright/personal.txt', 'mine');
  const before = snapshot(repo);
  const result = runCli(repo, ['migrate'], { home, input: 'y\n' });
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('Uncertain ownership');
  expect(snapshot(repo)).toEqual(before);
});

it.each(['unknown file', 'edited wiring', 'missing manifest', 'occupied extension folder'])(
  'refuses a migration with %s before touching the installation',
  (reason) => {
    const { repo, home } = legacyInstall();
    if (reason === 'unknown file') write(repo, '.agents/loopwright/hooks/personal.js', 'mine');
    if (reason === 'edited wiring')
      write(repo, '.codex/config.toml', '# BEGIN loopwright\nmodel = "mine"\n# END loopwright\n');
    if (reason === 'missing manifest') unlinkSync(join(repo, '.loopwright/manifest.json'));
    if (reason === 'occupied extension folder') write(repo, '.pi/extensions/hewpin/personal.js', 'mine');
    const before = snapshot(repo);
    const result = runCli(repo, ['migrate'], { home, input: 'y\n' });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/ownership|edited|conflict/i);
    expect(snapshot(repo)).toEqual(before);
  },
);

it.each(['settings', 'source', 'destination', 'already migrated task', 'already migrated settings'])(
  'preserves a concurrent edit to the %s and rolls back only its own changes across worktrees',
  (problem) => {
    const { repo, home } = legacyInstall();
    const linked = addWorktree(repo, 'other work', 'other');
    for (const root of [repo, linked]) write(root, oldTask, text);
    const settings = join(repo, '.claude/settings.json');
    const original = readFileSync(settings, 'utf8');
    const edits: [string, string][] = [];
    let trigger = join(repo, newTask);
    if (problem === 'settings') {
      trigger = settings;
      edits.push([settings, '{"model":"personal"}']);
    } else if (problem === 'destination') {
      edits.push([join(linked, newTask), text]);
    } else {
      trigger = join(linked, newTask);
      edits.push([join(linked, oldTask), 'Updated notes']);
      if (problem === 'already migrated task') edits.push([join(repo, newTask), 'My edits']);
      if (problem === 'already migrated settings') edits.push([settings, '{"model":"new"}']);
    }
    const result = runCli(repo, ['migrate'], {
      home,
      input: 'y\n',
      env: {
        NODE_OPTIONS: `--import=${pathToFileURL(repoPath('test/fixtures/migration-edit.mjs')).href}`,
        AFTER_WRITE: trigger,
        EDITS: JSON.stringify(edits),
      },
    });
    expect(result.exitCode, result.stderr).toBe(1);
    expect(result.stderr).toContain('Conflict');
    for (const [file, contents] of edits) expect(readFileSync(file, 'utf8')).toBe(contents);
    expect(readFileSync(join(repo, oldTask), 'utf8')).toBe(text);
    if (!problem.endsWith('settings')) expect(readFileSync(settings, 'utf8')).toBe(original);
    if (problem !== 'already migrated task') expect(existsSync(join(repo, newTask))).toBe(false);
    if (problem !== 'destination') expect(existsSync(join(linked, newTask))).toBe(false);
  },
);

it.skipIf(process.platform === 'win32')('preserves shared settings permissions on rollback and retry', () => {
  const run = checkouts();
  const file = join(run.repo, settings);
  chmodSync(file, 0o664);
  expect(inject(run, { action: 'fail', path: settings }).exitCode).not.toBe(0);
  run.restored();
  expect(statSync(file).mode & 0o777).toBe(0o664);
  run.retry();
  expect(statSync(file).mode & 0o777).toBe(0o664);
});

it('recovers after a full disk interrupts restoration of a removed task in another checkout', () => {
  const run = checkouts();
  expect(inject(run, { action: 'kill', path: join(run.linked, newTask) }).exitCode).not.toBe(0);
  expect(existsSync(join(run.repo, oldTask))).toBe(false);
  expect(inject(run, { action: 'full', path: oldTask }).exitCode).not.toBe(0);
  run.retry();
});

it('leaves a folder created just before interruption for manual inspection and recovers after it is moved aside', () => {
  const run = checkouts();
  const { repo, linked, home } = run;
  const folder = join(linked, '.hewpin');
  write(
    home,
    'stop.mjs',
    `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const mkdir = fs.mkdirSync;
fs.mkdirSync = (path, options) => {
  const result = mkdir(path, options);
  if (path === process.env.STOP_AT) process.exit(83);
  return result;
};
syncBuiltinESMExports();`,
  );
  const stopped = runCli(repo, ['migrate'], {
    home,
    input: 'y\n',
    env: { NODE_OPTIONS: `--import=${pathToFileURL(join(home, 'stop.mjs')).href}`, STOP_AT: folder },
  });
  expect(stopped.exitCode, stopped.stderr).toBe(83);
  expect(readdirSync(folder)).toEqual([]);
  const before = snapshot(repo, linked, join(repo, '.git'));
  const result = runCli(repo, ['migrate'], { home, input: 'y\n' });
  expect(result.exitCode).toBe(1);
  for (const phrase of [folder, 'ownership', 'hidden', 'empty', 'move', 'hewpin migrate'])
    expect(result.stderr).toContain(phrase);
  expect(snapshot(repo, linked, join(repo, '.git'))).toEqual(before);
  const aside = join(linked, 'inspect-later');
  renameSync(folder, aside);
  run.retry();
  expect(readdirSync(aside)).toEqual([]);
});

it('preflights the linked filesystem again before restoring any originals', () => {
  const run = checkouts();
  expect(inject(run, { action: 'kill', path: settings }).exitCode).not.toBe(0);
  const before = snapshot(run.repo, run.linked);
  const result = inject(run, { action: 'unsupported', path: run.linked, originals: [...run.saved.keys()] });
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain('Unsupported');
  expect(result.stderr).not.toContain('Touched original');
  expect(snapshot(run.repo, run.linked)).toEqual(before);
  run.retry();
});

function moveCompetingSaveAside(file: string) {
  const run = checkouts();
  const { repo, home } = run;
  const path = join(repo, file);
  const contents = 'My edit during migration\n';
  const result = inject(run, { action: 'save', path, contents });
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain('A competing save was put back');
  expect(readFileSync(path, 'utf8')).toBe(contents);
  write(repo, file, 'Later edit\n');
  const conflict = runCli(repo, ['migrate'], { home, input: 'y\n' });
  expect(conflict.stderr).toContain('Move competing saves aside');
  const aside = join(repo, 'inspect-later');
  renameSync(path, aside);
  return { run, path, aside, contents };
}

it('restores the task from the backup and keeps both editor saves after the user moves the file aside', () => {
  const { run, aside, contents } = moveCompetingSaveAside(oldTask);
  run.retry();
  expect(readFileSync(aside, 'utf8')).toBe('Later edit\n');
  expect(recoveryCopies(run)(Buffer.from(contents))).not.toHaveLength(0);
});

it('refuses an identical settings save but recognizes its own interrupted restore from the backup', () => {
  const { run, path, aside } = moveCompetingSaveAside(settings);
  const matching = run.saved.get(path)!.toString();
  expect(inject(run, { action: 'save', path, contents: matching }).exitCode).not.toBe(0);
  expect(readFileSync(path, 'utf8')).toBe(matching);
  const conflict = runCli(run.repo, ['migrate'], { home: run.home, input: 'y\n' });
  expect(conflict.stderr).toContain('Move competing saves aside');
  renameSync(path, `${aside}-matching`);
  expect(inject(run, { action: 'kill', path }).exitCode).not.toBe(0);
  run.retry();
});

it.each(['an edited file', 'an unrelated path in the journal', 'a matching file in an untouched worktree'])(
  'previews recovery without writes and stops for %s',
  (problem) => {
    const { repo, home } = legacyInstall();
    const linked = addWorktree(repo, 'untouched', 'other');
    for (const root of [repo, linked]) write(root, oldTask, text);
    const result = runCli(repo, ['migrate'], {
      home,
      input: 'y\n',
      env: {
        NODE_OPTIONS: `--import=${pathToFileURL(repoPath('test/fixtures/migration-fault.mjs')).href}`,
        MIGRATION_FAULT: 'interruption',
        MIGRATION_TASK: task,
      },
    });
    expect(result.exitCode).toBe(83);
    const before = snapshot(repo);
    for (const extra of [[], ['--dry-run']]) {
      expect(runCli(repo, ['migrate', ...extra], { home, input: 'n\n' }).stdout).toContain('Interrupted');
      expect(snapshot(repo)).toEqual(before);
    }
    if (problem === 'an edited file') write(repo, '.claude/settings.json', '{"model":"personal"}');
    else if (problem === 'a matching file in an untouched worktree') write(linked, newTask, text);
    else {
      const path = '.git/hewpin-migration/journal.json';
      const journal = readJson(join(repo, path));
      journal[0].after.push({ path: join(repo, 'private.txt'), hash: null });
      write(repo, path, JSON.stringify(journal));
    }
    const edited = snapshot(repo, linked);
    const retry = runCli(repo, ['migrate'], { home, input: 'y\n' });
    expect(retry.stderr).toContain(
      problem === 'an unrelated path in the journal' ? 'Unsafe recovery path' : 'Changed after interruption',
    );
    expect(snapshot(repo, linked)).toEqual(edited);
    expect(existsSync(join(repo, '.git/hewpin-migration/journal.json'))).toBe(true);
  },
);
