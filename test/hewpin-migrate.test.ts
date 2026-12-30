import { chmodSync, cpSync, existsSync, readFileSync, renameSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { describe, expect, it } from 'vitest';
import { addWorktree } from './checkout-name-helpers.js';
import { readJson, runCli } from './helpers.js';
import {
  config,
  legacyInstall,
  migrate,
  newTask,
  oldTask,
  snapshotWithRecovery as snapshot,
  text,
  userHook,
  userToml,
} from './hewpin-migrate-fixtures.js';
import { makeBareRepo } from './hooks/helpers.js';
import { write } from './hooks/pause-change-fixtures.js';
import { canBlockWrites } from './hooks/task-file-fixtures.js';
import { MODES, piTarget } from './pi-install-helpers.js';

const flags = (global: boolean) => (global ? ['--global'] : []);

function expectRefusal(repo: string, home: string, reason: RegExp, global: boolean, linked?: string) {
  const roots = [repo, home, ...(linked ? [linked] : [])];
  const before = snapshot(...roots);
  for (const extra of [[], ['--force']]) {
    const result = runCli(repo, ['migrate', ...flags(global), ...extra], { home, input: 'y\n' });
    const output = result.stdout + result.stderr;
    expect(output).not.toMatch(/unknown command/i);
    expect(result.exitCode, output).not.toBe(0);
    if (!extra.length || !output.includes('--force')) expect(output).toMatch(reason);
    expect(snapshot(...roots)).toEqual(before);
  }
}

for (const command of ['init', 'update']) {
  it.each(['repo installation', 'global installation', 'tasks only', 'linked tasks only'])(
    `${command} gives migration guidance for %s without creating parallel state`,
    (scope) => {
      const global = scope === 'global installation';
      const { repo, home } = scope.endsWith('only')
        ? piTarget('repo', makeBareRepo())
        : legacyInstall(global ? 'global' : 'repo');
      const linked = scope === 'linked tasks only' ? addWorktree(repo, 'tasks only', 'other') : undefined;
      if (scope.endsWith('only')) write(linked ?? repo, oldTask, text);
      const roots = [repo, home, ...(linked ? [linked] : [])];
      const before = snapshot(...roots);
      const result = runCli(repo, [command, ...flags(global), '--force'], { home, input: 'y\n' });
      const output = result.stdout + result.stderr;
      const guidance = global ? 'hewpin migrate --global' : 'hewpin migrate';
      expect(output.includes(guidance), `missing ${guidance}; got ${output.slice(0, 150)}`).toBe(true);
      expect(output).toMatch(/loopwright/i);
      expect(snapshot(...roots)).toEqual(before);
    },
  );
}

describe.each(MODES)('%s migration', (mode) => {
  const global = mode === 'global';
  it.each([
    ['a dry run', 'y\n', ['--dry-run']],
    ['a refusal', 'n\n', []],
    ['end of input', '', []],
    ['a blank answer', '\n', []],
  ] as const)('previews the move but changes nothing on %s', (_name, input, extra) => {
    const { repo, home } = legacyInstall(mode);
    const before = snapshot(repo, home);
    const result = runCli(repo, ['migrate', ...flags(global), ...extra], { home, input });
    const output = result.stdout + result.stderr;
    expect(output).toMatch(/loopwright/i);
    expect(output).toMatch(/hewpin/i);
    expect(output).toContain(global ? home : repo);
    if (extra.length) expect(result.exitCode, output).toBe(0);
    else {
      const prompt = output.search(/\[y\/n\]|\(y\/n\)|\byes\b/i);
      expect(prompt, output).toBeGreaterThan(0);
      const preview = output.slice(0, prompt);
      for (const word of [
        /loopwright/i,
        /hewpin/i,
        /close|stop|quit|exit/i,
        /sessions?/i,
        /helpers?|subagents?/i,
        /reviews?/i,
      ])
        expect(preview).toMatch(word);
    }
    expect(snapshot(repo, home)).toEqual(before);
  });

  it('does not let force stand in for confirmation', () => {
    const { repo, home } = legacyInstall(mode);
    const before = snapshot(repo, home);
    const result = runCli(repo, ['migrate', ...flags(global), '--force'], { home, input: '' });
    const output = result.stdout + result.stderr;
    expect(output).not.toMatch(/unknown command/i);
    expect(output).toMatch(/--force|confirm|\[y\/n\]|\(y\/n\)|\byes\b/i);
    expect(snapshot(repo, home)).toEqual(before);
  });

  it('does not overwrite an existing personal skill at the destination, even with force', () => {
    const { repo, home } = legacyInstall(mode);
    write(global ? home : repo, '.agents/skills/hewpin-flow/SKILL.md', 'My workflow\n');
    expectRefusal(repo, home, /conflict|exists|hewpin-flow|ownership/i, global);
  });

  it('moves only the confirmed installation and replaces its protections once alongside personal settings', () => {
    const { repo, home } = legacyInstall('both');
    const [root, other] = global ? [home, repo] : [repo, home];
    const before = snapshot(other);
    const output = migrate(repo, home, ...flags(global));
    expect(output).toMatch(/restart|reopen|start .*again/i);
    expect(snapshot(other)).toEqual(before);
    const tools = global ? '.config' : '.agents';
    const pi = global ? '.pi/agent' : '.pi';
    const manifest = join(root, global ? '.config/hewpin' : '.hewpin', 'manifest.json');
    expect(readJson(manifest).options.profile).toBe('deep');
    expect(existsSync(join(root, tools, 'hewpin/hooks/lw.mjs'))).toBe(false);
    expect(existsSync(join(root, global ? '.config/loopwright' : '.loopwright', 'manifest.json'))).toBe(false);
    for (const name of ['loopwright', 'hewpin']) {
      const current = name === 'hewpin';
      for (const file of [
        `${tools}/${name}/hooks/${current ? 'hewpin' : 'lw'}.mjs`,
        `.agents/skills/${name}-flow/SKILL.md`,
        `.claude/skills/${name}-flow/SKILL.md`,
        `.claude/agents/${name}-tester.md`,
        `.codex/agents/${name}-tester.toml`,
        `${pi}/agents/${name}-tester.md`,
        `${pi}/extensions/${name}/index.js`,
      ])
        expect(existsSync(join(root, file)), file).toBe(current);
    }
    expect(readFileSync(join(root, '.agents/skills/personal/SKILL.md'), 'utf8')).toBe(
      'Use loopwright and lw.mjs as literal examples.\n',
    );
    const claude = readJson(join(root, '.claude/settings.json'));
    expect(claude.model).toBe('mine');
    expect(claude.hooks.Stop).toContainEqual(userHook);
    const toml = readFileSync(join(root, '.codex/config.toml'), 'utf8');
    expect(toml).toContain(userToml);
    for (const hooks of [claude.hooks, parse(toml).hooks]) {
      const commands = JSON.stringify(hooks);
      expect(commands).not.toContain('loopwright/hooks/');
      for (const script of ['guard-locked-tests', 'stop-gate', 'reinject-context'])
        expect(commands.split(`hewpin/hooks/${script}.mjs`)).toHaveLength(2);
    }
  });
});

it('previews and migrates all checkouts together from a linked worktree, keeping tasks separate and settings shared', () => {
  const { repo, home } = legacyInstall();
  const installed = addWorktree(repo, 'installed checkout', 'feature');
  for (const dir of ['.agents', '.claude', '.codex', '.pi'])
    cpSync(join(repo, dir), join(installed, dir), { recursive: true, verbatimSymlinks: true });
  const linked = addWorktree(repo, 'tasks only', 'notes');
  const roots = [repo, installed, linked];
  for (const root of roots) write(root, oldTask, `${text}${root}\n`);
  const before = snapshot(...roots, home);
  const preview = migrate(installed, home, '--dry-run');
  for (const root of roots) expect(preview).toContain(root);
  expect(snapshot(...roots, home)).toEqual(before);
  migrate(installed, home);
  for (const root of roots) {
    expect(readFileSync(join(root, newTask), 'utf8')).toBe(`${text}${root}\n`);
    expect(existsSync(join(root, oldTask))).toBe(false);
    for (const file of ['manifest.json', 'config.json'])
      expect(existsSync(join(root, '.hewpin', file))).toBe(root === repo);
    expect(existsSync(join(root, '.agents/hewpin/hooks/hewpin.mjs'))).toBe(root !== linked);
    expect(existsSync(join(root, '.agents/loopwright/hooks/lw.mjs'))).toBe(false);
  }
  expect(readJson(join(repo, '.hewpin/config.json'))).toEqual(config);
  expect(readFileSync(join(installed, '.claude/settings.json'), 'utf8')).toContain(
    'hewpin/hooks/guard-locked-tests.mjs',
  );
});

it('migrates repository task data without installing a second copy of the global tools', () => {
  const { repo, home } = legacyInstall('global');
  write(repo, oldTask, text);
  const before = snapshot(home);
  migrate(repo, home);
  expect(snapshot(home)).toEqual(before);
  expect(readFileSync(join(repo, newTask), 'utf8')).toBe(text);
  for (const file of [oldTask, '.agents/hewpin', '.hewpin/manifest.json', '.claude/settings.json'])
    expect(existsSync(join(repo, file)), file).toBe(false);
});

it.skipIf(!canBlockWrites)('refuses before writing if a linked task folder cannot be read', () => {
  const { repo, home } = legacyInstall();
  const linked = addWorktree(repo, 'private checkout', 'private');
  const folder = join(linked, '.loopwright/tasks/paused');
  write(folder, 'mine.md', text);
  const before = snapshot(repo, home, linked);
  const mode = statSync(folder).mode;
  chmodSync(folder, 0);
  try {
    const result = runCli(repo, ['migrate'], { home, input: 'y\n' });
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/EACCES|permission|inaccessible|unreadable|paused/i);
  } finally {
    chmodSync(folder, mode);
  }
  expect(snapshot(repo, home, linked)).toEqual(before);
});

it.each([
  ['a missing linked worktree', /worktree|missing|inaccessible/i],
  ['a task conflict in a linked worktree', /conflict|exists|notes\.md|\.hewpin/i],
  ['a task folder linked outside the checkout', /symlink|link|unsafe|outside|junction/i],
  ['a modified managed file', /modified|edited|ownership|loopwright-tester/i],
  ['a manifest path outside the checkout', /unsafe|outside|path|manifest/i],
] as const)('refuses the whole repository before writing when it finds %s, even with force', (problem, reason) => {
  const { repo, home } = legacyInstall();
  let linked = addWorktree(repo, 'other checkout', 'feature');
  write(linked, oldTask, text);
  switch (problem) {
    case 'a missing linked worktree': {
      const moved = `${linked}-moved`;
      renameSync(linked, moved);
      linked = moved;
      break;
    }
    case 'a task conflict in a linked worktree':
      write(linked, newTask, 'My own task.\n');
      break;
    case 'a task folder linked outside the checkout':
      write(home, 'elsewhere/private.md', 'Private text\n');
      symlinkSync(join(home, 'elsewhere'), join(linked, '.loopwright/tasks/paused'), 'junction');
      break;
    case 'a modified managed file':
      write(repo, '.claude/agents/loopwright-tester.md', 'My own instructions.\n');
      break;
    case 'a manifest path outside the checkout': {
      const path = join(repo, '.loopwright/manifest.json');
      const manifest = readJson(path);
      const entry = manifest.files[0];
      cpSync(join(repo, entry.path), join(home, 'private.txt'));
      entry.path = join(home, 'private.txt');
      writeFileSync(path, JSON.stringify(manifest));
    }
  }
  expectRefusal(repo, home, reason, false, linked);
});
