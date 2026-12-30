import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { instructions, repoWith } from './instructions-helpers.js';

const PRESENT = {
  'package.json': JSON.stringify({ scripts: { build: 'x', test: 'x' } }),
  'src/cli.ts': 'x\n',
  'docs/present.md': 'x\n',
};

/** Each candidate as `<kind> <file>:<line> <text>`, sorted. */
const candidatesIn = (repo: string) =>
  instructions(repo)
    .candidates.map(({ kind, file, line, text }) => `${kind} ${file}:${line} ${text}`)
    .sort();

const candidates = (files: Record<string, string>) => candidatesIn(repoWith({ ...PRESENT, ...files }));

describe('candidates to look at', () => {
  it('names each missing path and link with its file and line', () => {
    const text = '# Rules\n\n- The entry point is `src/gone.ts`.\n- See [the guide](docs/gone.md) first.\n';
    expect(candidates({ 'AGENTS.md': text })).toEqual([
      'missing path AGENTS.md:3 src/gone.ts',
      'missing path AGENTS.md:4 docs/gone.md',
    ]);
  });

  it('names each npm script that package.json does not have, in text and in code blocks', () => {
    const text =
      '- Run `npm run lint` before a commit.\n\n```bash\nnpm run build\nnpm run deploy   # to staging\n```\n';
    expect(candidates({ 'AGENTS.md': text })).toEqual([
      'missing npm script AGENTS.md:1 lint',
      'missing npm script AGENTS.md:5 deploy',
    ]);
  });

  it('names every copy of an entry repeated word for word, also in another file', () => {
    const files = {
      'CLAUDE.md': '@AGENTS.md\n\n- Never commit secrets.\n',
      'AGENTS.md':
        '- Never commit secrets.\n- Keep functions short.\n- Keep functions small.\n- Never commit secrets.\n',
    };
    expect(candidates(files)).toEqual([
      'repeated entry AGENTS.md:1 Never commit secrets.',
      'repeated entry AGENTS.md:4 Never commit secrets.',
      'repeated entry CLAUDE.md:3 Never commit secrets.',
    ]);
  });

  it('looks a link up from the folder of its file, and a named path from the repository root', () => {
    const more = '- See [this](present.md) and [that](gone.md).\n- The entry point is `src/cli.ts`.\n';
    expect(candidates({ 'CLAUDE.md': '@docs/more.md\n', 'docs/more.md': more })).toEqual([
      'missing path docs/more.md:1 gone.md',
    ]);
  });

  it('names a Claude Code import that does not exist, and not one from outside the repository', () => {
    const files = { 'CLAUDE.md': '@docs/more.md\n@docs/gone.md\n@~/notes.md\n', 'docs/more.md': '@lost.md\n' };
    expect(candidates(files)).toEqual(['missing path CLAUDE.md:2 docs/gone.md', 'missing path docs/more.md:1 lost.md']);
  });

  it('covers the docs that the instruction files link', () => {
    const files = {
      'AGENTS.md':
        '- Read `docs/guide.md` when you deploy.\n- See [the hooks](docs/hooks.md).\n- Never commit secrets.\n',
      'docs/guide.md': '- The entry point is `src/gone.ts`.\n- See [this](gone.md).\n- Never commit secrets.\n',
      'docs/hooks.md': '- Run `npm run lint` first.\n',
    };
    expect(candidates(files)).toEqual([
      'missing npm script docs/hooks.md:1 lint',
      'missing path docs/guide.md:1 src/gone.ts',
      'missing path docs/guide.md:2 gone.md',
      'repeated entry AGENTS.md:3 Never commit secrets.',
      'repeated entry docs/guide.md:3 Never commit secrets.',
    ]);
  });

  it('leaves out docs that only a linked doc links', () => {
    const files = {
      'AGENTS.md': '- Read `docs/guide.md` when you deploy.\n',
      'docs/guide.md': '- See [the rest](rest.md).\n- Run `npm run lint` first.\n- Never commit secrets.\n',
      'docs/rest.md': '- The entry point is `src/gone.ts`.\n- Run `npm run deploy`.\n- Never commit secrets.\n',
    };
    expect(candidates(files)).toEqual(['missing npm script docs/guide.md:2 lint']);
  });

  it.each([
    ['a file', '- The entry point is `src/cli.ts`.'],
    ['a folder', '- Code lives in `src/`.'],
    ['a pattern that matches files', '- Format `src/*.ts`.'],
    ['a link to a part of a file', '- See [setup](docs/present.md#setup).'],
    ['a link to a part of the same file', '- See [setup](#setup).'],
    ['a web address', '- See [the site](https://example.com/docs/gone.md).'],
    ['a script', '- Run `npm run build` first.'],
    ['a script with arguments', '- Run `npm run build -- --watch`.'],
    ['npm commands that are not scripts', '- Run `npm install`, then `npm test`.'],
    ['headings and code fences that occur twice', '## Use\n\n```\na\n```\n\n## Use\n\n```\nb\n```'],
  ])('does not list %s', (_name, text) => {
    expect(candidates({ 'AGENTS.md': `${text}\n` })).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('lists no entry as repeated when AGENTS.md links to CLAUDE.md', () => {
    const repo = repoWith({ 'CLAUDE.md': '- Never commit secrets.\n' });
    symlinkSync('CLAUDE.md', join(repo, 'AGENTS.md'));
    expect(candidatesIn(repo)).toEqual([]);
  });
});
