import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { lockMigration } from '../src/core/recovery.js';
import { addWorktree } from './checkout-name-helpers.js';
import { readJson, repoPath, runCli } from './helpers.js';
import {
  config,
  legacyInstall,
  migrate,
  newTask,
  oldTask,
  snapshot,
  snapshotWithRecovery,
  task,
  text,
} from './hewpin-migrate-fixtures.js';
import { checkouts, faultEnv, inject, recoveryCopies, settings } from './hewpin-migrate-runs.js';
import { git, makeBareRepo } from './hooks/helpers.js';
import { write } from './hooks/pause-change-fixtures.js';
import { hp, savingTask } from './hooks/hp-save-helpers.js';
import { lockedTask } from './hooks/pause-fixtures.js';

function bareCheckouts(storage: string) {
  const seed = makeBareRepo();
  const bare = join(seed, storage);
  git(seed, ['clone', '--bare', seed, bare]);
  const first = addWorktree(bare, 'first', 'first');
  const second = addWorktree(bare, 'second', 'second');
  return { bare, first, second };
}

it.each(['storage.git', 'storage/.git'])('keeps install choices per checkout of %s', (storage) => {
  const { bare, first, second } = bareCheckouts(storage);
  const profiles = [
    [first, 'deep'],
    [second, 'lean'],
  ] as const;
  for (const [repo, profile] of profiles) {
    const init = runCli(repo, ['init', '--profile', profile]);
    expect(init.exitCode, init.stderr).toBe(0);
  }
  for (const [repo, profile] of profiles) {
    const update = runCli(repo, ['update']);
    expect(update.exitCode, update.stderr).toBe(0);
    expect(readJson(join(repo, '.hewpin/manifest.json')).options.profile).toBe(profile);
    expect(existsSync(join(repo, '.hewpin/config.json'))).toBe(true);
  }
  expect(existsSync(join(bare, '.hewpin'))).toBe(false);
});

it('explains how to recover shared records beside bare .git storage without treating its parent as a checkout', () => {
  const { bare, first, second } = bareCheckouts('storage/.git');
  const { home } = legacyInstall('repo', first);
  const shared = join(dirname(bare), '.loopwright');
  const local = join(first, '.loopwright');
  renameSync(local, shared);
  write(first, oldTask, text);
  const roots = [first, second, shared, bare];
  const before = snapshot(...roots);
  for (const command of ['init', 'update', 'migrate']) {
    const result = runCli(second, [command], { home, input: 'y\n' });
    expect(result.exitCode).toBe(1);
    for (const part of [shared, 'config.json', 'manifest.json', 'matching', 'hewpin migrate --dry-run'])
      expect(result.stderr).toContain(part);
  }
  expect(snapshot(...roots)).toEqual(before);
  for (const repo of [first, second]) cpSync(join(shared, 'config.json'), join(repo, '.loopwright/config.json'));
  cpSync(join(shared, 'manifest.json'), join(local, 'manifest.json'));
  renameSync(shared, join(home, 'saved-records'));
  const preview = migrate(second, home, '--dry-run');
  expect(preview.split(/\r?\n/)).not.toContain(`  ${dirname(bare)}`);
  migrate(second, home);
  for (const repo of [first, second]) expect(readJson(join(repo, '.hewpin/config.json'))).toEqual(config);
  expect(readFileSync(join(first, newTask), 'utf8')).toBe(text);
  expect(existsSync(join(second, '.hewpin/manifest.json'))).toBe(false);
});

it('shares the migration lock but not settings across checkouts of a bare repository', () => {
  const { bare, first, second } = bareCheckouts('storage.git');
  const { home } = legacyInstall('repo', first);
  for (const dir of ['.agents', '.claude', '.codex', '.pi', '.loopwright'])
    cpSync(join(first, dir), join(second, dir), { recursive: true, verbatimSymlinks: true });
  const models = [
    [first, 'first-model'],
    [second, 'second-model'],
  ] as const;
  for (const [repo, model] of models) {
    write(repo, '.loopwright/config.json', JSON.stringify({ models: { claude: { reviewer: model } } }));
    write(repo, oldTask, model);
  }
  const release = lockMigration(join(bare, 'hewpin-migration'));
  try {
    for (const repo of [first, second]) {
      const blocked = runCli(repo, ['migrate', '--dry-run'], { home });
      expect(blocked.exitCode).toBe(1);
      expect(blocked.stderr).toContain('Another migration');
    }
  } finally {
    release();
  }
  const preview = migrate(second, home, '--dry-run');
  expect(preview.split(/\r?\n/)).not.toContain(`  ${bare}`);
  migrate(second, home);
  for (const [repo, model] of models) {
    expect(readFileSync(join(repo, newTask), 'utf8')).toBe(model);
    expect(readJson(join(repo, '.hewpin/config.json')).models.claude.reviewer).toBe(model);
    expect(readFileSync(join(repo, '.claude/agents/hewpin-reviewer.md'), 'utf8')).toContain(`model: ${model}`);
  }
});

it('takes over the lock of a stopped migration whose process id the system gave to this run', () => {
  const pending = join(mkdtempSync(join(tmpdir(), 'hp-lock-')), 'hewpin-migration');
  mkdirSync(join(`${pending}.lock`, `${process.pid}-${randomUUID()}`), { recursive: true });
  lockMigration(pending)();
  expect(existsSync(`${pending}.lock`)).toBe(false);
});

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

it.each(['init', 'migrate'])('keeps similarly named personal hooks and marker comments during %s', (command) => {
  const { repo, home } = legacyInstall(command === 'init' ? 'global' : 'repo');
  const claude = command === 'init' ? { hooks: { Stop: [] } } : readJson(join(repo, settings));
  const personal = {
    hooks: [{ type: 'command', command: 'node my.loopwright/hooks/check.js && node myhewpin/hooks/check.js' }],
  };
  claude.hooks.Stop.push(personal);
  write(repo, settings, JSON.stringify(claude));
  const file = '.codex/config.toml';
  const comments = '# BEGIN loopwright-helper\n# END hewpin-helper\n';
  write(repo, file, comments + (command === 'init' ? '' : readFileSync(join(repo, file), 'utf8')));
  const result = runCli(repo, [command], { home, input: 'y\n' });
  expect(result.exitCode, result.stderr).toBe(0);
  expect(readJson(join(repo, settings)).hooks.Stop).toContainEqual(personal);
  expect(readFileSync(join(repo, file), 'utf8')).toContain(comments);
});

it.each([
  [settings, 'node .agents/loopwright/hooks/check.js'],
  ['.codex/config.toml', '# END loopwright\r\n'],
])('detects legacy wiring alone in %s', (file, value) => {
  const repo = makeBareRepo();
  write(repo, file, file === settings ? JSON.stringify({ command: value }) : value);
  const result = runCli(repo, ['init']);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('hewpin migrate');
});

it('does not claim a directory with only unrelated files as task data', () => {
  const { repo, home } = legacyInstall('global');
  write(repo, '.loopwright/personal.txt', 'mine');
  const before = snapshotWithRecovery(repo);
  const result = runCli(repo, ['migrate'], { home, input: 'y\n' });
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('Uncertain ownership');
  expect(result.stderr).toContain('Move unrelated files aside');
  expect(result.stderr).toContain('hewpin migrate --dry-run');
  expect(snapshotWithRecovery(repo)).toEqual(before);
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
    const before = snapshotWithRecovery(repo);
    const result = runCli(repo, ['migrate'], { home, input: 'y\n' });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/ownership|edited|conflict/i);
    if (reason === 'missing manifest' || reason === 'unknown file') {
      for (const part of ['matching manifest', 'backup', 'hewpin migrate --dry-run', 'Move unrelated files aside'])
        expect(result.stderr).toContain(part);
      if (reason === 'missing manifest') expect(result.stderr).toContain(join(repo, '.loopwright/manifest.json'));
    }
    expect(snapshotWithRecovery(repo)).toEqual(before);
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

it.each([
  ['migration', 'rename'],
  ['migration', 'link'],
  ['rollback', 'rename'],
  ['rollback', 'link'],
] as const)('recovers a competing save interrupted during %s (%s)', (phase, action) => {
  const run = checkouts();
  const { repo, home } = run;
  const path = join(repo, settings);
  const contents = 'Competing settings save\n';
  const save = { action: 'save', path, contents } as const;
  const env = phase === 'migration' ? faultEnv(save) : faultEnv({ action: 'fail', path }, save);
  const displaced = phase === 'migration' ? '.old' : '.undo';
  const result = runCli(repo, ['migrate'], {
    home,
    input: 'y\n',
    env: {
      ...env,
      NODE_OPTIONS: `${env.NODE_OPTIONS} --import=${pathToFileURL(repoPath('test/fixtures/migration-displaced.mjs')).href}`,
      LIVE: path,
      DISPLACED: displaced,
      STOP: action,
    },
  });
  expect(result.exitCode, result.stderr).toBe(83);
  expect(existsSync(path)).toBe(action === 'link');
  const before = snapshotWithRecovery(repo);
  const preview = migrate(repo, home, '--dry-run');
  expect(preview).toContain(displaced);
  expect(preview).toContain(path);
  expect(snapshotWithRecovery(repo)).toEqual(before);
  const aside = setAside(run, path, contents);
  expect(recoveryCopies(run)(Buffer.from(contents)).filter((copy) => copy !== aside)).not.toHaveLength(0);
  run.retry();
});

function setAside(
  { repo, home }: ReturnType<typeof checkouts>,
  path: string,
  contents: string,
  name = 'inspect-later',
) {
  const conflict = runCli(repo, ['migrate'], { home, input: 'y\n' });
  expect(conflict.exitCode).toBe(1);
  expect(conflict.stderr).toContain('Move competing saves aside');
  expect(readFileSync(path, 'utf8')).toBe(contents);
  expect(statSync(path).nlink).toBe(1);
  const aside = join(repo, name);
  renameSync(path, aside);
  return aside;
}

function moveCompetingSaveAside(file: string) {
  const run = checkouts();
  const { repo } = run;
  const path = join(repo, file);
  const contents = 'My edit during migration\n';
  const result = inject(run, { action: 'save', path, contents });
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain('A competing save was put back');
  expect(readFileSync(path, 'utf8')).toBe(contents);
  write(repo, file, 'Later edit\n');
  const aside = setAside(run, path, 'Later edit\n');
  return { run, path, aside, contents };
}

it('restores the task from the backup and keeps both editor saves after the user moves the file aside', () => {
  const { run, aside, contents } = moveCompetingSaveAside(oldTask);
  run.retry();
  expect(readFileSync(aside, 'utf8')).toBe('Later edit\n');
  expect(recoveryCopies(run)(Buffer.from(contents))).not.toHaveLength(0);
});

it('refuses an identical settings save but recognizes its own interrupted restore from the backup', () => {
  const { run, path } = moveCompetingSaveAside(settings);
  const matching = run.saved.get(path)!.toString();
  expect(inject(run, { action: 'save', path, contents: matching }).exitCode).not.toBe(0);
  setAside(run, path, matching, 'inspect-matching');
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
    const before = snapshotWithRecovery(repo, linked);
    for (const extra of [[], ['--dry-run']]) {
      expect(runCli(repo, ['migrate', ...extra], { home, input: 'n\n' }).stdout).toContain('Interrupted');
      expect(snapshotWithRecovery(repo, linked)).toEqual(before);
    }
    if (problem === 'an edited file') write(repo, '.claude/settings.json', '{"model":"personal"}');
    else if (problem === 'a matching file in an untouched worktree') write(linked, newTask, text);
    else {
      const path = '.git/hewpin-migration/journal.json';
      const journal = readJson(join(repo, path));
      journal[0].after.push({ path: join(repo, 'private.txt'), hash: null });
      write(repo, path, JSON.stringify(journal));
    }
    const edited = snapshotWithRecovery(repo, linked);
    const retry = runCli(repo, ['migrate'], { home, input: 'y\n' });
    expect(retry.stderr).toContain(
      problem === 'an unrelated path in the journal' ? 'Unsafe recovery path' : 'Changed after interruption',
    );
    expect(snapshotWithRecovery(repo, linked)).toEqual(edited);
    expect(existsSync(join(repo, '.git/hewpin-migration/journal.json'))).toBe(true);
  },
);
