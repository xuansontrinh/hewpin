import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runLw } from './helpers.js';
import { instructions, repoWith } from './instructions-helpers.js';

describe('personal instructions', () => {
  it.skipIf(process.platform === 'win32')('ignores a personal import even when its target has another name', () => {
    const text = '@CLAUDE.local.md\n';
    const repo = repoWith({ 'CLAUDE.md': text, 'notes.md': 'See [this](missing.md).\n' });
    symlinkSync('notes.md', join(repo, 'CLAUDE.local.md'));
    const { tools, candidates } = instructions(repo);
    expect(tools.claude.total).toBe(text.length);
    expect(candidates).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('falls back when the personal file links to itself', () => {
    const repo = repoWith({ 'AGENTS.md': 'Shared\n' });
    symlinkSync('CLAUDE.local.md', join(repo, 'CLAUDE.local.md'));
    expect(instructions(repo).tools.claude.files.map(({ path }) => path)).toEqual(['AGENTS.md']);
  });

  it('still falls back when a directory has the personal file name', () => {
    const repo = repoWith({ 'AGENTS.md': 'Shared\n', 'CLAUDE.local.md/notes.md': 'Local\n' });
    expect(instructions(repo).tools.claude.files.map(({ path }) => path)).toEqual(['AGENTS.md']);
  });

  // https://code.claude.com/docs/en/memory (When Claude Code reads AGENTS.md)
  it('keeps the personal file out of the report but lets it rule out the AGENTS.md fallback', () => {
    const repo = repoWith({
      'AGENTS.md': 'Shared\n',
      'CLAUDE.local.md': 'Personal\n',
      '.claude/rules/all.md': 'Rule\n',
    });
    const { tools } = instructions(repo);
    expect(tools.claude.files.map(({ path }) => path)).toEqual(['.claude/rules/all.md']);
    expect(tools.codex.files.map(({ path }) => path)).toEqual(['AGENTS.md']);
  });
});

const files = {
  'src/main.js': '',
  'package.json': JSON.stringify({ scripts: { 'build.js': 'node src/main.js' } }),
};

const hints = (text: string) =>
  instructions(repoWith({ ...files, 'AGENTS.md': text })).candidates.map(({ kind, line, text }) => [kind, line, text]);

describe('commands in instruction files', () => {
  it('finds single and double quoted file arguments and skips quoted messages', () => {
    expect(hints('Run `node "setup.js"`.\n```sh\nnode \'other.js\'\ngit commit -m "Update lost.js now"\n```')).toEqual([
      ['missing path', 1, 'setup.js'],
      ['missing path', 3, 'other.js'],
    ]);
  });

  it('checks the file after a quoted sed substitution', () => {
    expect(hints("`sed -i 's/foo/bar/' src/main.js` and `sed 's/a/b/g' src/lost.js`\n`ls 's/foo/bar/'`")).toEqual([
      ['missing path', 1, 'src/lost.js'],
      ['missing path', 2, 's/foo/bar/'],
    ]);
  });

  it('keeps punctuation inside a quoted name but leaves it out of a quoted sentence', () => {
    expect(hints('Run "npm run build.js." Then "npm run lint."\n`npm run "test."`')).toEqual([
      ['missing npm script', 1, 'lint'],
      ['missing npm script', 2, 'test.'],
    ]);
  });

  it('keeps a quoted message together after a quoted command', () => {
    expect(hints('`sh -c "npm run build.js" && git commit -m "Update lost.js now"`')).toEqual([]);
  });

  it('reads two quoted arguments as separate file names', () => {
    expect(hints('`node "setup.js" "input.js"`')).toEqual([
      ['missing path', 1, 'setup.js'],
      ['missing path', 1, 'input.js'],
    ]);
  });

  it('distinguishes a script name from a file argument even when they have the same extension', () => {
    expect(hints('`npm run build.js -- input.js` and `npm run-script --silent other.js`')).toEqual([
      ['missing path', 1, 'input.js'],
      ['missing npm script', 1, 'other.js'],
    ]);
  });

  it('reports both commands in a sentence and ignores prose about npm', () => {
    expect(hints('Run npm run build and npm run lint.\nAfter npm run the tests.')).toEqual([
      ['missing npm script', 1, 'build'],
      ['missing npm script', 1, 'lint'],
    ]);
  });

  it('keeps legitimate script names in commands while ignoring articles in plain text', () => {
    expect(hints('After npm run a check.\n`npm run the -- all`\n```sh\nnpm run an argument\n```')).toEqual([
      ['missing npm script', 2, 'the'],
      ['missing npm script', 4, 'an'],
    ]);
  });

  it('recognizes quoted script names and quoted file arguments in the same command', () => {
    expect(hints('`npm run "build.js" -- "input.js"` and `node "src/other.js"`')).toEqual([
      ['missing path', 1, 'input.js'],
      ['missing path', 1, 'src/other.js'],
    ]);
  });

  it('checks quoted names and does not treat a script argument as part of its name', () => {
    expect(hints('`npm run "check.js" -- "other.js"` and `npm run-script build.js -- input.js`')).toEqual([
      ['missing path', 1, 'other.js'],
      ['missing path', 1, 'input.js'],
      ['missing npm script', 1, 'check.js'],
    ]);
  });

  it('keeps command examples separate from prose on the same line', () => {
    expect(hints('After npm run the tests. Compare `npm run the tests` with `npm run lint`.')).toEqual([
      ['missing npm script', 1, 'the'],
      ['missing npm script', 1, 'lint'],
    ]);
  });

  it('keeps the workspace option with its command', () => {
    expect(hints('Run npm run build and npm run lint -w web.')).toEqual([['missing npm script', 1, 'build']]);
  });

  it('leaves a workspace script to its own package even if its name ends in .js', () => {
    expect(hints('`npm run -w web test.js` and `npm run --workspace web lint.js`')).toEqual([]);
  });

  it('still checks paths when scripts in package.json is a list', () => {
    const repo = repoWith({
      ...files,
      'package.json': '{"scripts":[]}',
      'AGENTS.md': 'Run `npm run build` and `node setup.js`.',
    });
    const r = runLw(repo, ['instructions']);
    expect(r.code, r.stderr).toBe(0);
    expect(r.stderr).toMatch(/^loopwright: package\.json cannot be read, .*\n$/);
    expect(JSON.parse(r.stdout).candidates).toEqual([
      { kind: 'missing path', file: 'AGENTS.md', line: 1, text: 'setup.js' },
    ]);
  });
});
