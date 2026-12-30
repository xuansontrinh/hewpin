import { existsSync, lstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename } from 'node:path';
import { expect, it } from 'vitest';
import { readRepoFile, repoPath } from './helpers.js';
import { git } from './hooks/helpers.js';

const files = git(repoPath('.'), ['ls-files', '-z'])
  .split('\0')
  // Follow unstaged hook renames without scanning unrelated untracked files.
  .map((path) => (/^test\/hooks\/lw[-.]/.test(path) && !existsSync(repoPath(path)) ? path.replace('/lw', '/hp') : path))
  .filter((path) => path && lstatSync(repoPath(path), { throwIfNoEntry: false })?.isFile());

const obsolete = /loopwright|\bhp\.mjs\b/i;
// Match abbreviation components, including camel case, not words like always, malware or InstallWriter.
const abbreviation = /(?:^|[^a-zA-Z0-9])[Ll][Ww](?![a-z])|[a-z0-9]L[wW](?![a-z])/;
function wrongName(text: string) {
  return obsolete.test(text) || abbreviation.test(text) || /hewpin/i.test(text.replace(/hewpin|Hewpin|HEWPIN/g, ' '));
}

it('uses hp for hook tests and helpers, keeping hewpin.mjs as the state tool', () => {
  expect(files.filter(wrongName).slice(0, 10)).toEqual([]);
  expect(files).toEqual(
    expect.arrayContaining([
      'content/hooks/hewpin.mjs',
      'test/hooks/hp.test.ts',
      'test/hooks/hp-save-helpers.ts',
      'test/hooks/hp-write-helpers.ts',
    ]),
  );
  expect(files.some((path) => /^test\/hooks\/hp-.*\.test\.ts$/.test(path))).toBe(true);
});

it('creates and looks up temporary runs with the same hp prefix', () => {
  expect(basename(tmpdir())).toMatch(/^hp-test-run-/);
  const benchmark = readRepoFile('docs/benchmarking.md');
  expect(benchmark).toContain('/tmp/hp-bench-$RUN');
  expect(benchmark).toContain('projects/*hp-bench-$RUN');
});

const savedExample = 'Keep loopwright, .loopwright/ and lw.mjs in the example.';
const oldTool = '.agents/loopwright/hooks/lw.mjs';
const oldSkill = 'Use loopwright and lw.mjs as literal examples.';
const oldProgress = 'hewpin|loopwright) progress';
const oldHooks = String.raw`loopwright\/hooks`;
const liveWorkflow = 'https://github.com/xuansontrinh/loopwright/actions/workflows/ci.yml';

// Exempt only the reviewed fragments, so a migration fixture cannot hide a stale helper or command.
const legacy: Record<string, string[]> = {
  '.prettierignore': ['.loopwright/'],
  'content/hooks/context.mjs': ['the hand fix, then /loopwright-review again'],
  'content/hooks/hewpin.mjs': [oldProgress, "'.loopwright'", 'loopwright data or an unfinished migration'],
  'content/hooks/task-file.mjs': ["'loopwright:'", oldProgress],
  'src/cli.ts': ['migration from loopwright'],
  'src/commands/migrate.ts': ['loopwright data', 'loopwright tools', 'loopwright files', 'loopwright to Hewpin'],
  'src/core/legacy.ts': [
    "'lw.mjs'",
    "'loopwright'",
    "'loopwright-'",
    oldHooks,
    'END) loopwright',
    'Found loopwright files',
  ],
  'src/core/recovery.ts': ["'loopwright-'"],
  'src/install/claude-settings.ts': ['edited loopwright hook'],
  'src/install/migration-plan.ts': [
    'loopwright/hooks/',
    oldHooks,
    '$1 loopwright',
    'BEGIN loopwright',
    'END loopwright',
    'END) loopwright',
    'loopwright block',
    'loopwright hook',
    'loopwright tasks',
    'loopwright manifest',
  ],
  'scripts/check-cost.mjs': ['HEWPIN|LOOPWRIGHT', "legacy ? 'lw.mjs'", String.raw`skills\/loopwright-`],
  'scripts/demo-pages.mjs': ["https://github.com/${project ?? 'xuansontrinh/loopwright'}"],
  'scripts/usage-report.mjs': [String.raw`(?:hewpin|lw)\.mjs`],
  'test/check-cost-edges.test.ts': ['content/hooks/lw.mjs', 'content/skills/loopwright-flow'],
  'test/fixtures/migration-fault.mjs': ["'.loopwright'"],
  'test/hewpin-migrate-fixtures.ts': [
    'asLoopwright',
    "'lw.mjs'",
    "'loopwright'",
    "'LOOPWRIGHT_'",
    '.loopwright',
    '.config/loopwright',
    'echo loopwright',
    oldSkill,
    '`lw.mjs`',
  ],
  'test/hewpin-migrate-runs.ts': [oldTool, '.loopwright/config.json', '.loopwright/manifest.json'],
  'test/hewpin-migrate.test.ts': [
    oldTool,
    oldSkill,
    '/loopwright/i',
    '.loopwright',
    '.config/loopwright',
    "'loopwright'",
    'hewpin/hooks/lw.mjs',
    'loopwright/hooks/',
    "'hewpin' : 'lw'",
    'loopwright-tester',
  ],
  'test/hooks/hewpin-migrate-tasks.test.ts': [
    "'.loopwright'",
    savedExample,
    'loopwright|hewpin',
    'readers still use loopwright',
  ],
  'test/migration-edges.test.ts': [
    '.loopwright',
    '.config/loopwright',
    '.agents/loopwright',
    'BEGIN loopwright',
    'END loopwright',
  ],
  'test/hewpin-install.test.ts': [String.raw`\bloopwright (init`, String.raw`loopwright|\blw\.mjs`],
  'test/hewpin-integrations.test.ts': [
    String.raw`\blw\.mjs`,
    String.raw`\bLOOPWRIGHT_`,
    String.raw`\bloopwright-`,
    '.loopwright',
    String.raw`\/loopwright\b`,
    "LOOPWRIGHT_HOOKS: 'off'",
  ],
  'test/hewpin-release.test.ts': ['/loopwright/', `deprecate ["']?loopwright`],
  'test/demo-preview.test.ts': ['/loopwright/i'],
  'test/readme-positioning.test.ts': ['historical loopwright', 'loopwright|hewpin', 'loopwright|TaskCrew'],
  'test/ci-times-report.test.ts': [
    'lw-pulled-locks-local-only.test.ts',
    'lw-task-folder-started-task.test.ts',
    'lw-minor-fixes-line.test.ts',
  ],
  'test/usage-report-stage-calls.test.ts': ["['hewpin.mjs', 'lw.mjs']"],
  'README.md': [
    `](${liveWorkflow}/badge.svg)](${liveWorkflow})`,
    'loopwright installed',
    'using loopwright',
    'migrate-from-loopwright',
    'loopwright, before the rename',
    'loopwright/pull/312',
  ],
  'docs/installation.md': [
    'migrate from loopwright',
    'Migrate from loopwright',
    'migrate-from-loopwright',
    'using loopwright',
    'find loopwright',
    'no loopwright files',
    '| `loopwright`',
    '| `loopwright-*`',
    '| `.loopwright/`',
    '| `' + oldTool + '`',
    '| `~/.config/loopwright/`',
    '| `LOOPWRIGHT_*`',
  ],
  'docs/releasing.md': ['migrate-from-loopwright', 'from `xuansontrinh/loopwright`', 'deprecate `loopwright`'],
  'docs/benchmarking.md': [
    'first loopwright version that has `lw.mjs brief`',
    '| loopwright |',
    'ran the real `loopwright-reviewer`',
    'from loopwright',
    'review (loopwright)',
    'loopwright reviews',
    'loopwright/issues/232',
    "loopwright's own changes",
    'review log into `.loopwright/`',
    'reviewers with `LOOPWRIGHT_ROLE=reviewer`',
    'With `LOOPWRIGHT_HOOKS=off`',
  ],
  'docs/ci-test-times.md': [
    '`lw.mjs` runs started',
    '`lw.mjs` command about',
    '`lw.mjs` runs that still repeat',
    'lw-whole-branch-go-back.test.ts',
  ],
};

it('keeps pre-rename examples and measured names without using them for current commands or identifiers', () => {
  expect(readRepoFile('test/check-cost-edges.test.ts')).toContain('content/hooks/lw.mjs');
  expect(readRepoFile('test/hooks/hewpin-migrate-tasks.test.ts')).toContain(savedExample);
  expect(readRepoFile('docs/benchmarking.md')).toContain('loopwright-reviewer');
  expect(readRepoFile('docs/ci-test-times.md')).toContain('lw-whole-branch-go-back.test.ts');
  for (const log of ['other', 'windows'])
    expect(readRepoFile(`test/fixtures/ci-times/${log}.log`)).toContain('test/hooks/lw.test.ts');

  const stale: string[] = [];
  for (const path of files) {
    if (
      path === 'test/hewpin-naming.test.ts' ||
      /\.(?:gif|png)$|^test\/fixtures\/ci-times\/(?:other|windows)\.log$/.test(path)
    )
      continue;
    let text = readRepoFile(path);
    if (path === 'package-lock.json') text = text.replace(/"integrity": "[^"]*"/g, '');
    for (const fragment of legacy[path] ?? []) text = text.replaceAll(fragment, ' ');
    const lines = text.split('\n');
    const index = lines.findIndex(wrongName);
    if (index >= 0) stale.push(`${path}:${index + 1} ${lines[index].trim().slice(0, 100)}`);
  }
  expect(stale.slice(0, 20)).toEqual([]);
});
