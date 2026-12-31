import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addWorktree } from './checkout-name-helpers.js';
import { readJson, runCli } from './helpers.js';
import { snapshot } from './hewpin-migrate-fixtures.js';
import { commitAll } from './hooks/fingerprint-submodule-helpers.js';
import { git, makeBareRepo } from './hooks/helpers.js';
import { refusesWith } from './hooks/refusal-helpers.js';
import { hp, TASK } from './hooks/session-fixtures.js';
import { piTarget } from './pi-install-helpers.js';

function checkouts({ flags = [], committed }: { flags?: string[]; committed?: 'lf' | 'crlf' } = {}) {
  const main = piTarget('repo', makeBareRepo());
  main.run(['init', ...flags]);
  if (committed) {
    git(main.repo, ['config', 'core.autocrlf', String(committed === 'crlf')]);
    commitAll(main.repo, 'Share the installation');
  }
  const linked = piTarget('repo', addWorktree(main.repo, 'other', 'other'));
  const manifest = join(main.repo, '.hewpin/manifest.json');
  return { main, linked, manifest, before: readFileSync(manifest, 'utf8') };
}

const reviewer = (repo: string) => join(repo, '.claude/agents/hewpin-reviewer.md');
const changeReviewer = (repo: string) =>
  writeFileSync(join(repo, '.hewpin/config.json'), '{"models":{"claude":{"reviewer":"sonnet"}}}');

function expectUnsafe({ main, linked }: ReturnType<typeof checkouts>) {
  const roots = [main.repo, dirname(linked.repo)];
  const before = snapshot(...roots);
  for (const command of ['init', 'update', 'uninstall']) {
    const result = runCli(linked.repo, [command, '--force'], { home: linked.home });
    expect(result.exitCode, result.stdout).toBe(1);
    expect(result.stderr).toMatch(/unsafe|manifest/i);
    expect(snapshot(...roots)).toEqual(before);
  }
}

describe.each(['local', 'inherited'])('%s installation record in a linked worktree', (source) => {
  it.each(['parent', 'absolute', 'personal skill', 'settings', 'hooks', 'tool', 'agent', 'stale link', 'file link'])(
    'refuses an unsafe entry (%s) before changing either checkout',
    (problem) => {
      const pair = checkouts({ committed: 'lf' });
      const { main, linked } = pair;
      if (source === 'local') linked.run(['update']);
      const path = source === 'local' ? join(linked.repo, '.hewpin/worktree-install.json') : pair.manifest;
      const record = readJson(path);
      if (problem === 'settings')
        record.config.push({ file: join(main.repo, '.codex/config.toml'), kind: 'codex-block' });
      else if (problem === 'hooks') record.config.push({ file: '.other/config.json', kind: 'other-hooks' });
      else if (problem === 'file link') {
        rmSync(linked.agentPath('tester'));
        symlinkSync(main.agentPath('tester'), linked.agentPath('tester'), 'file');
      } else {
        let key = '../notes.txt';
        if (problem === 'personal skill') key = '.agents/skills/personal/SKILL.md';
        if (problem === 'absolute') key = join(linked.repo, key);
        if (problem === 'tool' || problem === 'agent') {
          const [tool, role] = problem === 'tool' ? ['github', 'reviewer'] : ['junie', 'review'];
          record.config.push({ file: `.${tool}/config.json`, kind: `${tool}-hooks` });
          key = `.${tool}/agents/hewpin-${role}.md`;
        }
        if (problem === 'stale link') {
          const dir = '.agents/hewpin/retired';
          symlinkSync(dirname(linked.repo), join(linked.repo, dir), 'junction');
          key = `${dir}/notes.txt`;
        }
        const file = resolve(linked.repo, key);
        mkdirSync(dirname(file), { recursive: true });
        const entry = record.files[0];
        writeFileSync(file, readFileSync(join(linked.repo, entry.path)));
        record.files.push({ ...entry, path: key });
      }
      writeFileSync(path, JSON.stringify(record));
      expectUnsafe(pair);
    },
  );
});

describe('uninstall in a linked worktree without a local install record', () => {
  it.each(['lf', 'crlf'] as const)('previews and removes only unchanged files in the %s checkout', (committed) => {
    const { main, linked, manifest, before } = checkouts({ committed });
    const settings = join(linked.repo, '.claude/settings.json');
    const codex = join(linked.repo, '.codex/config.toml');
    const original = readFileSync(reviewer(linked.repo), 'utf8');
    expect(original.includes('\r\n')).toBe(committed === 'crlf');
    const replacement = linked.agentPath('tester');
    rmSync(replacement);
    mkdirSync(replacement);
    const other = join(replacement, 'mine.md');
    const edited = linked.agentPath('scout');
    writeFileSync(other, 'unrelated\n');
    const mine = linked.agent('scout').replace('hewpin-scout', 'my-scout');
    writeFileSync(edited, mine);
    const agent = linked.agent('implementer');
    const manual = committed === 'lf' ? agent.replaceAll('\n', '\r\n') : agent.replace('\r\n', '\n');
    writeFileSync(linked.agentPath('implementer'), manual);
    const preview = linked.run(['uninstall', '--dry-run']);
    expect(preview).toContain(`Would remove ${reviewer(linked.repo)}`);
    expect(preview).toContain(`Would update ${settings}`);
    expect(preview).toContain(`Would update ${codex}`);
    expect(preview).toContain(`kept modified file ${edited}`);
    expect(preview).not.toContain(manifest);
    expect(preview).not.toContain('worktree-install.json');
    expect(readFileSync(reviewer(linked.repo), 'utf8')).toBe(original);
    for (const file of [settings, codex]) expect(readFileSync(file, 'utf8')).toContain('hewpin/hooks/');

    linked.run(['uninstall']);
    expect(existsSync(reviewer(linked.repo))).toBe(false);
    expect(existsSync(linked.extension)).toBe(false);
    for (const file of [settings, codex]) expect(readFileSync(file, 'utf8')).not.toContain('hewpin/hooks/');
    expect(linked.agent('scout')).toBe(mine);
    expect(linked.agent('implementer')).toBe(manual);
    expect(readFileSync(other, 'utf8')).toBe('unrelated\n');
    expect(git(main.repo, ['status', '--porcelain'])).toBe('');
    expect(readFileSync(manifest, 'utf8')).toBe(before);
  });

  it('previews and cleans just the managed wiring when no installed file matches', () => {
    const { main, linked, manifest, before } = checkouts();
    const settings = join(linked.repo, '.claude/settings.json');
    const codex = join(linked.repo, '.codex/config.toml');
    mkdirSync(join(linked.repo, '.claude'));
    mkdirSync(join(linked.repo, '.codex'));
    const hooks = readJson(join(main.repo, '.claude/settings.json'));
    const json = JSON.stringify({ ...hooks, model: 'mine' });
    const toml = 'model = "mine"\r\n\r\n' + readFileSync(join(main.repo, '.codex/config.toml'), 'utf8');
    writeFileSync(settings, json);
    writeFileSync(codex, toml);
    const preview = linked.run(['uninstall', '--dry-run']);
    for (const file of [settings, codex]) expect(preview).toContain(`Would update ${file}`);
    expect(readFileSync(settings, 'utf8')).toBe(json);
    expect(readFileSync(codex, 'utf8')).toBe(toml);
    linked.run(['uninstall']);
    expect(readJson(settings)).toEqual({ model: 'mine' });
    expect(readFileSync(codex, 'utf8')).toBe('model = "mine"\r\n');
    expect(readFileSync(manifest, 'utf8')).toBe(before);
  });

  it('does not follow a linked folder back into the main install', () => {
    const pair = checkouts({ committed: 'lf' });
    const { main, linked } = pair;
    const claude = join(linked.repo, '.claude');
    rmSync(claude, { recursive: true });
    symlinkSync(join(main.repo, '.claude'), claude, 'junction');
    expectUnsafe(pair);
    rmSync(claude);
    linked.run(['uninstall']);
    expect(existsSync(linked.extension)).toBe(false);
    expect(git(main.repo, ['status', '--porcelain'])).toBe('');
  });

  it('leaves a shared skills link alone when the checkout has no Hewpin files', () => {
    const { linked } = checkouts();
    const link = join(linked.repo, '.claude/skills');
    mkdirSync(join(linked.repo, '.claude'));
    mkdirSync(join(linked.repo, '.agents/skills'), { recursive: true });
    symlinkSync('../.agents/skills', link, 'dir');
    linked.run(['uninstall']);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
  });
});

it('checks new output paths before creating state, even without a manifest', () => {
  const { repo, home } = piTarget('repo', makeBareRepo());
  mkdirSync(join(repo, '.claude'));
  symlinkSync(home, join(repo, '.claude/agents'), 'junction');
  const before = snapshot(repo, home);
  const result = runCli(repo, ['init', '--force'], { home });
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('Unsafe link');
  expect(snapshot(repo, home)).toEqual(before);
});

describe('update in a new linked worktree', () => {
  it('updates a CRLF checkout without prompting for Git conversions or claiming untracked files', () => {
    const { main, linked, manifest, before } = checkouts({ committed: 'crlf' });
    const untracked = linked.agentPath('scout');
    const mine = linked.agent('scout');
    git(linked.repo, ['rm', '--cached', '--', untracked]);
    changeReviewer(main.repo);
    const output = linked.run(['update'], 'n\n');
    expect(output).toContain(`${untracked} was modified`);
    expect(output.match(/was modified/g)).toHaveLength(1);
    expect(readFileSync(reviewer(linked.repo), 'utf8')).toMatch(/^model: sonnet$/m);
    linked.run(['uninstall']);
    expect(existsSync(linked.extension)).toBe(false);
    expect(linked.agent('scout')).toBe(mine);
    expect(readFileSync(manifest, 'utf8')).toBe(before);
  });

  it('removes the reviewer rendered with a changed model without losing the main install or its manifest', () => {
    const { main, linked, manifest, before } = checkouts();
    changeReviewer(main.repo);
    linked.run(['update']);
    expect(readFileSync(reviewer(linked.repo), 'utf8')).toMatch(/^model: sonnet$/m);
    expect(linked.run(['uninstall', '--dry-run'])).not.toContain(manifest);
    linked.run(['uninstall']);
    expect(existsSync(reviewer(linked.repo))).toBe(false);
    expect(existsSync(linked.extension)).toBe(false);
    expect(existsSync(main.extension)).toBe(true);
    expect(readFileSync(manifest, 'utf8')).toBe(before);
    main.run(['uninstall']);
    expect(existsSync(main.extension)).toBe(false);
    expect(existsSync(reviewer(main.repo))).toBe(false);
  });

  it('inherits the main options on first update and remembers linked overrides for helpers and the state tool', () => {
    const { main, linked, manifest, before } = checkouts({ flags: ['--no-hook', '--profile', 'deep'] });
    linked.run(['update', '--dry-run']);
    expect(existsSync(join(linked.repo, '.hewpin'))).toBe(false);
    linked.run(['update']);
    expect(existsSync(join(linked.repo, '.agents/hewpin/hooks/hewpin.mjs'))).toBe(true);
    expect(readFileSync(reviewer(linked.repo), 'utf8')).toMatch(/^effort: xhigh$/m);
    expect(existsSync(join(linked.repo, '.claude/settings.json'))).toBe(false);
    for (const args of [['update', '--profile', 'lean'], ['update']]) {
      linked.run(args);
      expect(readFileSync(reviewer(linked.repo), 'utf8')).toMatch(/^effort: medium$/m);
      expect(hp(linked.repo, ['effort', 'reviewer']).stdout.trim()).toBe('medium');
    }
    expect(git(linked.repo, ['status', '--porcelain'])).not.toContain('.hewpin');
    expect(readFileSync(manifest, 'utf8')).toBe(before);
    expect(readFileSync(reviewer(main.repo), 'utf8')).toMatch(/^effort: xhigh$/m);
  });

  it('protects the linked install from being stashed even without a main install', () => {
    const linked = piTarget('repo', addWorktree(makeBareRepo(), 'other', 'other'));
    linked.run(['update']);
    hp(linked.repo, ['start', TASK]);
    refusesWith(linked.repo, ['pause', 'later', '--stash'], /Hewpin's own files/);
  });

  it('updates files it generated but keeps edits even when the main checkout is uninstalled first', () => {
    const { main, linked, manifest, before } = checkouts();
    linked.run(['init', '--no-hook', '--no-symlink', '--profile', 'deep']);
    expect(readFileSync(manifest, 'utf8')).toBe(before);
    const edited = linked.agentPath('scout');
    writeFileSync(edited, 'mine\n');
    changeReviewer(main.repo);
    expect(linked.run(['update'], 'n\n')).toContain('was modified');
    expect(readFileSync(reviewer(linked.repo), 'utf8')).toMatch(/^model: sonnet$/m);
    expect(existsSync(linked.extension)).toBe(false);
    expect(existsSync(join(linked.repo, '.claude/skills'))).toBe(false);
    main.run(['uninstall']);
    linked.run(['uninstall']);
    expect(existsSync(reviewer(linked.repo))).toBe(false);
    expect(readFileSync(edited, 'utf8')).toBe('mine\n');
    expect(linked.run(['uninstall'])).toContain('no manifest found');
  });
});
