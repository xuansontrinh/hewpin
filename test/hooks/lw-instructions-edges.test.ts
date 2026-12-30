import { mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeFiles } from '../check-cost-helpers.js';
import { runLw } from './helpers.js';
import { instructions, repoWith } from './instructions-helpers.js';

const PRESENT = {
  'package.json': JSON.stringify({ scripts: { build: 'x' } }),
  'src/cli.ts': 'x\n',
  'docs/a b.md': 'x\n',
  'app/[id]/page.tsx': 'x\n',
  'content/hooks/start.mjs': 'x\n',
  '.github/workflows/ci.yml': 'x\n',
  '.gitignore': 'dist/\n*.local.md\n',
};

/** Each candidate of an AGENTS.md that holds `text`, as `<kind> <line> <text>`. */
const candidates = (text: string, files: Record<string, string> = PRESENT) =>
  instructions(repoWith({ ...files, 'AGENTS.md': text })).candidates.map((c) => `${c.kind} ${c.line} ${c.text}`);

describe('candidates', () => {
  it.each([
    ['a path in a shell block', '```bash\nnode scripts/gone.mjs   # start\n```\n', ['missing path 2 scripts/gone.mjs']],
    ['a path in a command', 'Run `node scripts/gone.mjs --all`.\n', ['missing path 1 scripts/gone.mjs']],
    ['a file name in a command', 'Run `node gone.mjs --all`.\n', ['missing path 1 gone.mjs']],
    [
      'file names in a shell block',
      '```bash\nnode gone.mjs   # start\ncd web && CI=1 npx tsx gone.ts; bun run lost.ts\n```\n',
      ['missing path 2 gone.mjs', 'missing path 3 gone.ts', 'missing path 3 lost.ts'],
    ],
    ['a file name directly after a package manager', '`bun gone.ts`\n', ['missing path 1 gone.ts']],
    ['a path with a line number', 'See `src/gone.ts:12`.\n', ['missing path 1 src/gone.ts']],
    ['a path without an extension in a folder that exists', 'See `src/gone`.\n', ['missing path 1 src/gone']],
    ['a pattern that matches nothing', 'Format `src/*.{js,jsx}`.\n', ['missing path 1 src/*.{js,jsx}']],
    ['a file name that no folder holds', 'See `gone.ts`.\n', ['missing path 1 gone.ts']],
    ['a path that only ends like a deeper one', 'See `ooks/start.mjs`.\n', ['missing path 1 ooks/start.mjs']],
    ['a pattern that no folder matches', 'See `hooks/*.ts`.\n', ['missing path 1 hooks/*.ts']],
    ['a link to a file in a deeper folder', '[it](hooks/start.mjs)\n', ['missing path 1 hooks/start.mjs']],
    ['a link to a file that git ignores', '[it](dist/cli.js)\n', ['missing path 1 dist/cli.js']],
    ['a link defined on its own line', 'See [it][1].\n\n[1]: docs/gone.md\n', ['missing path 3 docs/gone.md']],
    ['a link defined in angle brackets', '[1]: <docs/gone.md> "it"\n', ['missing path 1 docs/gone.md']],
    ['a link from the repository root', 'See [it](/docs/gone.md).\n', ['missing path 1 /docs/gone.md']],
    ['a link once when its text is the same path', '[`docs/x.md`](docs/x.md)\n', ['missing path 1 docs/x.md']],
    ['a script at the end of a sentence', 'Use npm run lint.\n', ['missing npm script 1 lint']],
    ['a script after npm flags', '`npm run --silent lint`\n', ['missing npm script 1 lint']],
    [
      'an entry repeated with other line breaks',
      '- Never commit\n  secrets.\n\nNever commit secrets.\n',
      ['repeated entry 1 Never commit secrets.', 'repeated entry 4 Never commit secrets.'],
    ],
  ])('name %s', (_name, text, expected) => {
    expect(candidates(text)).toEqual(expected);
  });

  it.each([
    ['a file name that another folder holds', 'See `cli.ts`.'],
    ['a file name in a command that another folder holds', 'Run `node start.mjs`.'],
    ['packages in commands', '`npm install chart.ts`, `cd web && yarn add -D chart.ts` and `npx chart.ts --init`'],
    ['packages in a shell block', '```bash\nsudo npm  i chart.ts   # not moment.ts\npnpm add chart.ts moment.ts\n```'],
    ['quoted text and output files of a command', '`git commit -m "Update gone.ts now"` and `node start.mjs > out.ts`'],
    ['a path in a deeper folder', 'See `hooks/start.mjs`, `./hooks/start.mjs` and `workflows/ci.yml`.'],
    ['a folder in a deeper folder', 'See `hooks/` and `workflows/`.'],
    ['a pattern that a deeper folder matches', '`hooks/*.mjs`, `hooks/{start,stop}.mjs`, `workflows/*.yml`, `hook*/`'],
    ['paths that git ignores', 'See `dist/cli.js`, `dist/`, `dist/*.js` and `notes.local.md`.\n\n@notes.local.md'],
    ['a word with a dot that is no file name', 'Read `process.stdin`.'],
    ['a path with brackets in a folder name', 'See `app/[id]/page.tsx`.'],
    ['a path with a space in backticks', 'See `docs/a b.md`, `docs/a b.md:3` and `a b.md`.'],
    ['a link with an encoded space', 'See [it](docs/a%20b.md).'],
    ['branches, packages and slash commands', '`origin/main`, `@types/node`, `/hewpin-flow`'],
    ['placeholders', '`docs/<name>.md`, `docs/{name}.md`, `$HOME/x.md`, `~/x.md`'],
    ['a path outside the repository', '`../other/x.md` and [it](../other/x.md)'],
    ['a path in a block that is not a shell', "```ts\nimport x from './gone.js';\n```"],
    ['a mention that is not an import', 'Ask @alice or @bob.'],
    ['a package in plain text', 'Install @types/node or @types/node@20.1.0.'],
    ['a script of another package', '`npm run lint -w web` and `npm run lint --prefix web`'],
    ['a script pattern', '`npm run test:*` and `npm run <script>`'],
    ['lines that introduce a list', 'Commands:\n\n- a\n\nCommands:\n\n- b'],
    ['a comment', '<!--\n@docs/gone.md\n[it](docs/gone.md)\n-->'],
  ])('leave out %s', (_name, text) => {
    expect(candidates(`${text}\n`)).toEqual([]);
  });

  it.skipIf(process.platform === 'win32').each([
    ['AGENTS.md', 'CLAUDE.md'],
    ['CLAUDE.md', 'AGENTS.md'],
  ])('name the file to edit when %s is a link to %s', (link, source) => {
    const repo = repoWith({ [source]: 'See `docs/gone.md`.\n' });
    symlinkSync(source, join(repo, link));
    expect(instructions(repo).candidates.map(({ file }) => file)).toEqual([source]);
  });

  it('name an entry that two files with identical content hold only when it also occurs elsewhere', () => {
    const copy = '- Never commit secrets.\n- Keep functions short.\n';
    const files = { 'docs/a.md': copy, 'docs/b.md': copy };
    const links = 'See `docs/a.md` and `docs/b.md`.\n';
    expect(candidates(links, files)).toEqual([]);
    expect(candidates(`${links}\n- Never commit secrets.\n`, files)).toEqual([
      'repeated entry 3 Never commit secrets.',
      'repeated entry 1 Never commit secrets.',
      'repeated entry 1 Never commit secrets.',
    ]);
  });

  it('name an entry that repeats inside each of two files with identical content', () => {
    const copy = '- Never commit secrets.\n\n- Never commit secrets.\n';
    expect(candidates('See `docs/a.md` and `docs/b.md`.\n', { 'docs/a.md': copy, 'docs/b.md': copy })).toHaveLength(4);
  });

  it('cut the text of a long repeated entry, so a near copy of a file adds less output than the two files hold', () => {
    const rules = Array.from(
      { length: 50 },
      (_, i) => `- Rule ${i}: ${'keep each change small and tested '.repeat(8)}`,
    );
    const text = `See \`docs/copy.md\`.\n\n${rules.join('\n')}\n`;
    const repo = repoWith({ 'AGENTS.md': text, 'docs/copy.md': text.replace('See', 'Read') });
    const { stdout } = runLw(repo, ['instructions']);
    const repeated = JSON.parse(stdout).candidates.filter((c: { kind: string }) => c.kind === 'repeated entry');
    expect(repeated).toHaveLength(100);
    expect(repeated[0]).toEqual({
      kind: 'repeated entry',
      file: 'AGENTS.md',
      line: 3,
      text: 'Rule 0: keep each change small and tested keep each change s…',
    });
    expect(stdout.length).toBeLessThan(2 * text.length);
  });

  it.each([
    ['damaged', '{ broken'],
    ['null', 'null'],
    ['a list', '[]'],
  ])('come with the sizes and a warning when package.json is %s', (_name, content) => {
    const text = 'Run `npm run lint`. See `docs/gone.md`.\n';
    const r = runLw(repoWith({ 'package.json': content, 'AGENTS.md': text }), ['instructions']);
    expect(r.code, r.stderr).toBe(0);
    expect(r.stderr).toMatch(/^hewpin: package\.json cannot be read, .*\n$/);
    const { tools, candidates } = JSON.parse(r.stdout);
    expect(tools.codex.total).toBe(text.length);
    expect(candidates).toEqual([{ kind: 'missing path', file: 'AGENTS.md', line: 1, text: 'docs/gone.md' }]);
  });

  // Node 22.14 warns about its glob functions; later versions do not, so only a run on that version can fail here.
  it('come without a Node warning when a pattern is looked up', () => {
    const r = runLw(repoWith({ ...PRESENT, 'AGENTS.md': 'Format `src/*.js` and `src/*.ts`.\n' }), ['instructions']);
    expect(r).toMatchObject({ code: 0, stderr: '' });
  });

  it('name no npm script in a repository without a package.json', () => {
    expect(candidates('Run `npm run lint`.\n', {})).toEqual([]);
  });
});

it('linked docs leave out a personal file that a repository file names or links, in any folder', () => {
  const personal = 'See `docs/gone.md`.\n';
  const { linkedDocs, candidates } = instructions(
    repoWith({
      'AGENTS.md': 'See `CLAUDE.local.md` and [this](web/CLAUDE.local.md).\n',
      'CLAUDE.local.md': personal,
      'web/CLAUDE.local.md': personal,
    }),
  );
  expect(linkedDocs).toEqual([]);
  expect(candidates).toEqual([]);
});

it('linked docs include files named in backticks with a space, and links defined in angle brackets', () => {
  const { linkedDocs } = instructions(
    repoWith({
      'AGENTS.md': 'See `docs/a b.md` and [it][1].\n\n[1]: <docs/c d.md>\n',
      'docs/a b.md': 'x\n',
      'docs/c d.md': 'x\n',
    }),
  );
  expect(linkedDocs.map(({ path }) => path)).toEqual(['docs/a b.md', 'docs/c d.md']);
});

describe('files loaded at the start', () => {
  const claudePaths = (repo: string) =>
    instructions(repo)
      .tools.claude.files.map(({ path }) => path)
      .sort();

  it('counts the hops of an import along its shortest way', () => {
    const files = { 'a.md': '@b.md\n', 'b.md': '@c.md\n', 'c.md': '@d.md\n', 'd.md': '@e.md\n', 'e.md': 'x\n' };
    expect(claudePaths(repoWith({ ...files, 'CLAUDE.md': '@a.md\n@d.md\n' }))).toEqual([
      'CLAUDE.md',
      'a.md',
      'b.md',
      'c.md',
      'd.md',
      'e.md',
    ]);
  });

  it('leave out a personal file that a repository file imports, in any folder', () => {
    const files = {
      'CLAUDE.md': '@CLAUDE.local.md\n@web/CLAUDE.local.md\n',
      'CLAUDE.local.md': '@more.md\nSee `docs/gone.md`.\n',
      'web/CLAUDE.local.md': 'x\n'.repeat(10_000),
      'more.md': 'x\n',
    };
    const { tools, candidates } = instructions(repoWith(files));
    expect(tools.claude).toEqual({
      files: [{ path: 'CLAUDE.md', bytes: files['CLAUDE.md'].length }],
      total: files['CLAUDE.md'].length,
      limitsPassed: [],
    });
    expect(candidates).toEqual([]);
  });

  it('includes an import with a space in its path', () => {
    const files = { 'CLAUDE.md': '@my\\ docs/api.md\n', 'my docs/api.md': 'x\n' };
    expect(claudePaths(repoWith(files))).toEqual(['CLAUDE.md', 'my docs/api.md']);
  });

  it.skipIf(process.platform === 'win32')('leaves out a link to a file outside the repository', () => {
    const outside = mkdtempSync(join(tmpdir(), 'lw-outside-'));
    writeFiles(outside, { 'notes.md': 'x\n' });
    const repo = repoWith({ 'CLAUDE.md': '@notes.md\n' });
    symlinkSync(join(outside, 'notes.md'), join(repo, 'notes.md'));
    expect(claudePaths(repo)).toEqual(['CLAUDE.md']);
  });

  it('are the same when the command runs in a subfolder', () => {
    const repo = repoWith({ 'AGENTS.md': 'x\n', 'src/cli.ts': 'x\n' });
    expect(runLw(join(repo, 'src'), ['instructions']).stdout).toBe(runLw(repo, ['instructions']).stdout);
  });
});
