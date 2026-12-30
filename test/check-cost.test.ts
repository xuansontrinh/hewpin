import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { contentRoot, listContent } from '../src/core/content.js';
import { git, isolatedEnv, makeRepo } from './hooks/helpers.js';
import { lw } from './hooks/lw-save-helpers.js';
import { lines, readContent, readJson, readRepoFile } from './helpers.js';
import { filesIn } from './pi-install-helpers.js';

const ROOT = resolve(__dirname, '..');
// One run starts the state tool many times, and a program start is much slower on Windows.
const LIMIT = process.platform === 'win32' ? 600_000 : 180_000;
const COMMANDS = [
  'status',
  'await-user',
  'resume',
  'stage',
  ...['tester', 'implementer', 'reviewer'].map((role) => `brief ${role}`),
  ...['main', 'tester', 'implementer', 'reviewer'].map((role) => `context ${role}`),
];
const COUNTS = [0, 68];

const GROWN = {
  committed: 'prompts/standards.md',
  staged: 'agents/scout.md',
  unstaged: 'skills/hewpin-park/SKILL.md',
};
const SHRUNK = 'agents/tester.md';
const ADDED = 'skills/hewpin-extra/SKILL.md';
const REMOVED = 'prompts/blocked-branch.md';
const CHANGED_ON_MAIN = 'prompts/glossary.md';
/** Ten characters, twenty bytes. */
const TWENTY_BYTES = 'é'.repeat(10);
const LONGER_OUTPUT = 100;

const bytes = (rel: string, root: string) => Buffer.byteLength(readContent(rel, root));

function checkCost(repo: string, home: string) {
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts/check-cost.mjs')], {
    cwd: repo,
    encoding: 'utf8',
    timeout: LIMIT - 5_000,
    env: isolatedEnv({ HOME: home, USERPROFILE: home, NO_COLOR: '1' }),
  });
  return { exitCode: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** A repository on main that holds Hewpin's content and CLAUDE.md, with an active task. */
function hewpinRepo(): string {
  const repo = makeRepo();
  cpSync(contentRoot(), join(repo, 'content'), { recursive: true });
  writeFileSync(join(repo, 'CLAUDE.md'), readRepoFile('CLAUDE.md'));
  writeFileSync(join(repo, '.gitattributes'), '* -text\n');
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', 'content']);
  lw(repo, ['start', 'tasks/2026-11-08-x.md']);
  return repo;
}

function ownHome(): string {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-cost-home-')));
  mkdirSync(join(home, '.config/hewpin'), { recursive: true });
  writeFileSync(join(home, '.config/hewpin/config.json'), '{}\n');
  return home;
}

/** Everything the check must leave alone; `.hewpin/` is among the files. */
const userState = (repo: string, home: string) => ({
  files: Object.entries(filesIn(repo)).filter(([path]) => !path.startsWith('.git/')),
  index: git(repo, ['ls-files', '--stage']),
  worktrees: git(repo, ['worktree', 'list', '--porcelain']),
  home: filesIn(home),
});

/** The numbers after `label` on a line, in order: the bytes on main, the bytes now and the difference come first. */
const numbersAfter = (line: string, label: string | RegExp): number[] =>
  [
    ...line
      .split(label)
      .at(-1)!
      .matchAll(/[+-]?\d[\d,]*(\.\d+)?/g),
  ].map(([n]) => Number(n.replaceAll(',', '')) + 0);

describe('check:cost on a branch with changes', () => {
  let repo: string;
  let onMain: Record<string, number>;
  let result: ReturnType<typeof checkCost>;
  let before: ReturnType<typeof userState>;
  let after: ReturnType<typeof userState>;

  const content = (file: string) => join(repo, 'content', file);
  const measured = () =>
    ['skills', 'agents', 'prompts'].flatMap((d) => listContent(d, content('')).map((f) => `${d}/${f}`));
  const sizes = () => Object.fromEntries(measured().map((file) => [file, bytes(file, content(''))]));
  const fileLines = (file: string) => lines(result.stdout, file).filter((line) => numbersAfter(line, file).length > 0);
  const commandLines = (command: string, count: number) =>
    lines(result.stdout, new RegExp(`(?<![\\w-])${command.replace(' ', '\\s+')}(?![\\w-])`), `${count} locked`);
  const commandBytes = (command: string, count: number) => {
    const [line] = commandLines(command, count);
    expect(line, `${command} with ${count} locked files`).toBeDefined();
    return numbersAfter(line!, `${count} locked`).slice(0, 3);
  };

  beforeAll(() => {
    repo = hewpinRepo();
    const home = ownHome();
    onMain = sizes();
    git(repo, ['switch', '-q', '-c', 'work']);
    appendFileSync(content(GROWN.committed), TWENTY_BYTES);
    git(repo, ['commit', '-q', '-a', '-m', 'work']);
    git(repo, ['switch', '-q', 'main']);
    appendFileSync(content(CHANGED_ON_MAIN), TWENTY_BYTES);
    git(repo, ['commit', '-q', '-a', '-m', 'main goes on']);
    git(repo, ['switch', '-q', 'work']);

    appendFileSync(content(GROWN.staged), TWENTY_BYTES);
    git(repo, ['add', content(GROWN.staged)]);
    appendFileSync(content(GROWN.unstaged), TWENTY_BYTES);
    writeFileSync(content(SHRUNK), readContent(SHRUNK, content('')).slice(20));
    mkdirSync(content('skills/hewpin-extra'));
    writeFileSync(content(ADDED), 'x'.repeat(1234));
    rmSync(content(REMOVED));
    appendFileSync(join(repo, 'CLAUDE.md'), TWENTY_BYTES);
    // Leading spaces make every output longer and leave its JSON readable.
    const [shebang, ...code] = readContent('hooks/hewpin.mjs', content('')).split('\n');
    writeFileSync(
      content('hooks/hewpin.mjs'),
      [shebang, `process.stdout.write(' '.repeat(${LONGER_OUTPUT}));`, ...code].join('\n'),
    );

    before = userState(repo, home);
    result = checkCost(repo, home);
    after = userState(repo, home);
  }, LIMIT);

  it('exits 0 although files and outputs grew', () => {
    expect(result.exitCode, result.stderr).toBe(0);
  });

  it('prints one line for each skill, agent file and prompt with its bytes on main, now and the difference', () => {
    const now = sizes();
    for (const file of measured().filter((f) => f !== ADDED)) {
      const found = fileLines(file);
      expect(found, file).toHaveLength(1);
      expect(numbersAfter(found[0]!, file), file).toEqual([onMain[file], now[file], now[file]! - onMain[file]!]);
    }
  });

  it.each([
    ['a commit of the branch', GROWN.committed, 20],
    ['a staged edit', GROWN.staged, 20],
    ['an unstaged edit', GROWN.unstaged, 20],
    ['an edit that shortens a file', SHRUNK, -20],
    ['no change for a file only main changed since the branch left it', CHANGED_ON_MAIN, 0],
  ])('counts %s', (_name, file, difference) => {
    const [line] = fileLines(file);
    expect(line).toBeDefined();
    expect(numbersAfter(line!, file)[2]).toBe(difference);
  });

  it('prints one line for CLAUDE.md', () => {
    const now = bytes('CLAUDE.md', repo);
    const found = fileLines('CLAUDE.md');
    expect(found).toHaveLength(1);
    expect(numbersAfter(found[0]!, 'CLAUDE.md')).toEqual([now - 20, now, 20]);
  });

  it('lists a file that is not in git yet as added', () => {
    const [line, ...more] = fileLines(ADDED);
    expect(more).toEqual([]);
    expect(line).toMatch(/\badded\b/i);
    expect(numbersAfter(line!, ADDED)).toContain(1234);
  });

  it('lists a deleted file as removed', () => {
    const [line, ...more] = fileLines(REMOVED);
    expect(more).toEqual([]);
    expect(line).toMatch(/\bremoved\b/i);
    expect(numbersAfter(line!, REMOVED)).toContain(-onMain[REMOVED]!);
  });

  it.each(COMMANDS.flatMap((command) => COUNTS.map((count) => [command, count] as const)))(
    'prints one line for %s with %i locked files, with its bytes and median run time',
    (command, count) => {
      expect(commandLines(command, count)).toHaveLength(1);
      const [main, now, difference] = commandBytes(command, count);
      expect(main).toBeGreaterThan(0);
      expect([now, difference]).toEqual([main! + LONGER_OUTPUT, LONGER_OUTPUT]);
      expect(commandLines(command, count)[0]).toMatch(/\d\s*ms\b/);
      expect(result.stdout).toMatch(/\bmedian\b/i);
    },
  );

  it('measures the outputs with that many files really locked', () => {
    const [none, many] = COUNTS.map((count) => commandBytes('status', count)[1]!);
    expect(many! - none!).toBeGreaterThan(68 * '{"path":"a"},'.length);
  });

  it("leaves the working files, git's index and worktree list, the task and the home folder unchanged", () => {
    expect(result.exitCode, result.stderr).toBe(0);
    expect(after).toEqual(before);
  });
});

describe('check:cost setup', () => {
  it('stops with a message that names the missing main branch', () => {
    const repo = hewpinRepo();
    git(repo, ['branch', '-q', '-m', 'trunk']);
    const r = checkCost(repo, ownHome());
    expect(r.exitCode).toBe(1);
    expect(lines(r.stderr, /\bmain\b/, /\bbranch\b/)).toHaveLength(1);
    expect(r.stderr).not.toMatch(/^\s+at /m);
  });

  it('npm run check:cost starts the script', () => {
    expect(readJson(join(ROOT, 'package.json')).scripts).toMatchObject({
      'check:cost': expect.stringContaining('node scripts/check-cost.mjs'),
    });
  });
});
