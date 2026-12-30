import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeFiles } from '../check-cost-helpers.js';
import { runHp } from './helpers.js';
import { instructions, repoWith, type InstructionsReport, type SizedFile } from './instructions-helpers.js';
import { EXTRA, refusesWith, taskRepo } from './refusal-helpers.js';

type Tool = keyof InstructionsReport['tools'];
const TOOLS: Tool[] = ['claude', 'codex', 'pi'];

const paths = (files: SizedFile[]) => files.map((f) => f.path).sort();
const loadedBy = (files: Record<string, string>, tool: Tool) => paths(instructions(repoWith(files)).tools[tool].files);

/** Text of `bytes` bytes in fewer characters. */
const textOf = (bytes: number) => 'é'.repeat(Math.floor(bytes / 2)) + 'x'.repeat(bytes % 2);

/** Every file outside .git/ with its content. */
const filesIn = (repo: string) =>
  readdirSync(repo, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name))
    .filter((f) => !f.startsWith(join(repo, '.git', '/')))
    .sort()
    .map((f) => [f, readFileSync(f, 'utf8')]);

describe('files each tool loads at the start', () => {
  it('lists them with their bytes and total, and follows imports only for Claude Code', () => {
    const imports = '@AGENTS.md\n@docs/more.md\n';
    const { tools } = instructions(
      repoWith({ 'CLAUDE.md': imports, 'AGENTS.md': textOf(100), 'docs/more.md': textOf(31) }),
    );
    expect(tools.claude.files).toHaveLength(3);
    expect(tools.claude.files).toEqual(
      expect.arrayContaining([
        { path: 'CLAUDE.md', bytes: imports.length },
        { path: 'AGENTS.md', bytes: 100 },
        { path: 'docs/more.md', bytes: 31 },
      ]),
    );
    expect(tools.claude.total).toBe(imports.length + 131);
    for (const tool of ['codex', 'pi'] as const)
      expect(tools[tool], tool).toEqual({ files: [{ path: 'AGENTS.md', bytes: 100 }], total: 100, limitsPassed: [] });
  });

  it('reports no files and a total of 0 in a repository without instruction files', () => {
    const { tools } = instructions(repoWith({}));
    for (const tool of TOOLS) expect(tools[tool], tool).toEqual({ files: [], total: 0, limitsPassed: [] });
  });

  // https://code.claude.com/docs/en/memory (Choose where to put CLAUDE.md files, Set up rules, AGENTS.md)
  // https://developers.openai.com/codex/guides/agents-md (How Codex discovers guidance)
  // https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/configuration.md
  it.each<[Tool, string, string[], string[]]>([
    ['claude', 'AGENTS.md without a CLAUDE.md', ['AGENTS.md'], ['AGENTS.md']],
    ['claude', 'CLAUDE.md and not AGENTS.md when it has both', ['AGENTS.md', 'CLAUDE.md'], ['CLAUDE.md']],
    ['claude', '.claude/CLAUDE.md', ['.claude/CLAUDE.md'], ['.claude/CLAUDE.md']],
    ['codex', 'AGENTS.override.md in place of AGENTS.md', ['AGENTS.md', 'AGENTS.override.md'], ['AGENTS.override.md']],
    ['codex', 'no CLAUDE.md', ['CLAUDE.md'], []],
    ['pi', 'CLAUDE.md without an AGENTS.md', ['CLAUDE.md'], ['CLAUDE.md']],
    ['pi', 'AGENTS.override.md in place of AGENTS.md', ['AGENTS.md', 'AGENTS.override.md'], ['AGENTS.override.md']],
  ])('%s loads %s', (tool, _what, present, loaded) => {
    expect(loadedBy(Object.fromEntries(present.map((path) => [path, 'x\n'])), tool)).toEqual(loaded);
  });

  it('counts a Claude Code rule for every file, and not one for some paths only', () => {
    const files = {
      'CLAUDE.md': 'x\n',
      '.claude/rules/all.md': 'x\n',
      '.claude/rules/api.md': '---\npaths:\n  - "src/api/**"\n---\nx\n',
    };
    expect(loadedBy(files, 'claude')).toEqual(['.claude/rules/all.md', 'CLAUDE.md']);
  });

  it('leaves out personal files and imports from outside the repository', () => {
    const home = mkdtempSync(join(tmpdir(), 'hp-home-'));
    writeFiles(home, { '.claude/CLAUDE.md': 'x\n', '.codex/AGENTS.md': 'x\n', 'notes.md': 'x\n' });
    const repo = repoWith({ 'CLAUDE.md': '@AGENTS.md\n@~/notes.md\n', 'AGENTS.md': 'x\n', 'CLAUDE.local.md': 'x\n' });
    const { tools } = instructions(repo, { HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex') });
    expect(paths(tools.claude.files)).toEqual(['AGENTS.md', 'CLAUDE.md']);
    expect(paths(tools.codex.files)).toEqual(['AGENTS.md']);
  });
});

describe('Claude Code imports', () => {
  it('are followed up to four hops, each from the folder of the file that names it', () => {
    const files = {
      'CLAUDE.md': '@docs/one.md\n',
      'docs/one.md': '@two.md\n',
      'docs/two.md': '@deep/three.md\n',
      'docs/deep/three.md': '@four.md\n',
      'docs/deep/four.md': '@five.md\n',
      'docs/deep/five.md': 'x\n',
    };
    expect(loadedBy(files, 'claude')).toEqual([
      'CLAUDE.md',
      'docs/deep/four.md',
      'docs/deep/three.md',
      'docs/one.md',
      'docs/two.md',
    ]);
  });

  it('count a file once when two files import it or it imports back', () => {
    const files = { 'CLAUDE.md': '@a.md\n@b.md\n', 'a.md': '@shared.md\n', 'b.md': '@shared.md\n' };
    const { claude } = instructions(repoWith({ ...files, 'shared.md': '@CLAUDE.md\n' })).tools;
    expect(paths(claude.files)).toEqual(['CLAUDE.md', 'a.md', 'b.md', 'shared.md']);
    expect(claude.total).toBe(claude.files.reduce((sum, f) => sum + f.bytes, 0));
  });

  it('are not read from code spans and code blocks', () => {
    const text = 'Write `@span.md` to import.\n\n```\n@block.md\n```\n\nSee @inline.md for more.\n';
    const files = { 'CLAUDE.md': text, 'span.md': 'x\n', 'block.md': 'x\n', 'inline.md': 'x\n' };
    expect(loadedBy(files, 'claude')).toEqual(['CLAUDE.md', 'inline.md']);
  });
});

describe('size limits', () => {
  const KIB = 1024;

  it.each<[string, number, string[], string[]]>([
    ['exactly 16 KiB passes none', 16 * KIB, [], []],
    ['one byte over 16 KiB passes that limit in every tool', 16 * KIB + 1, ['16 KiB'], ['16 KiB']],
    ['exactly 32 KiB does not pass the Codex limit', 32 * KIB, ['16 KiB'], ['16 KiB']],
    ['one byte over 32 KiB passes both in Codex only', 32 * KIB + 1, ['16 KiB', '32 KiB'], ['16 KiB']],
  ])('%s', (_name, bytes, codex, others) => {
    const { tools } = instructions(repoWith({ 'AGENTS.md': textOf(bytes), 'CLAUDE.md': textOf(bytes) }));
    expect(tools.codex.limitsPassed).toEqual(codex);
    for (const tool of ['claude', 'pi'] as const) expect(tools[tool].limitsPassed, tool).toEqual(others);
  });

  it('are compared with the total of all files a tool loads', () => {
    const { tools } = instructions(
      repoWith({ 'CLAUDE.md': '@AGENTS.md\n@more.md\n', 'AGENTS.md': textOf(9 * KIB), 'more.md': textOf(9 * KIB) }),
    );
    expect(tools.claude.limitsPassed).toEqual(['16 KiB']);
    expect(tools.codex.limitsPassed).toEqual([]);
  });
});

describe('linked docs', () => {
  it('are listed with their bytes and count toward no total or limit', () => {
    const agents =
      '- Read `docs/agents/tests.md` when you add a test.\n- See [the hooks](docs/hooks.md#wiring).\n- Entry: `src/cli.ts`.\n';
    const { tools, linkedDocs } = instructions(
      repoWith({
        'CLAUDE.md': '@AGENTS.md\n',
        'AGENTS.md': agents,
        'docs/agents/tests.md': textOf(40_000),
        'docs/hooks.md': textOf(25),
        'docs/unlinked.md': 'x\n',
        'src/cli.ts': 'x\n',
      }),
    );
    expect(linkedDocs).toHaveLength(2);
    expect(linkedDocs).toEqual(
      expect.arrayContaining([
        { path: 'docs/agents/tests.md', bytes: 40_000 },
        { path: 'docs/hooks.md', bytes: 25 },
      ]),
    );
    expect(tools.claude.total).toBe('@AGENTS.md\n'.length + agents.length);
    expect(tools.codex.total).toBe(agents.length);
    for (const tool of TOOLS) expect(tools[tool].limitsPassed, tool).toEqual([]);
  });
});

describe('the instructions command only reads', () => {
  it.each([
    ['a word', [EXTRA]],
    ['a flag', ['--bogus']],
    ['a word and a flag', [EXTRA, '--bogus']],
  ])('refuses %s it does not use and names it', (_name, unused) => {
    refusesWith(taskRepo(), ['instructions', ...unused], new RegExp(`instructions: unused ${unused.join(' ')}`));
  });

  it.each([
    ['without .hewpin/', () => repoWith({ 'AGENTS.md': 'x\n' })],
    ['with an active task', taskRepo],
  ])('changes no file in a repository %s', (_name, makeRepository) => {
    const repo = makeRepository();
    const before = filesIn(repo);
    const r = runHp(repo, ['instructions']);
    expect(r.code, r.stderr).toBe(0);
    expect(filesIn(repo)).toEqual(before);
  });
});
