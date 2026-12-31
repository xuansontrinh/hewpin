import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { makeBareRepo } from './hooks/helpers.js';
import { GUARDED_ROLES, piTarget } from './pi-install-helpers.js';
import { helperExtension, piSession } from './pi-session-helpers.js';

const NO_HOOK = ['--no-hook'];

/** Installs Hewpin globally and, when `repoFlags` are given, also in the repo pi starts in. */
function installed({ globalFlags = [], repoFlags }: { globalFlags?: string[]; repoFlags?: string[] } = {}) {
  const global = piTarget('global', makeBareRepo());
  global.run(['init', ...globalFlags]);
  const repo = piTarget('repo', global.repo);
  if (repoFlags) repo.run(['init', ...repoFlags]);
  return { global, repo };
}

type Installs = ReturnType<typeof installed>;

/** HEWPIN_PI in a session whose extension for helpers can load protections. */
const reported = async (
  { global, repo }: Installs,
  { cwd = repo.repo, ...options }: { cwd?: string; agentDir?: string } = {},
) => (await piSession(cwd, { home: global.home, others: [helperExtension()], ...options })).seen();

const LISTED = /extensions:\n {2}- .*\n/;

/** Replaces the list of extensions in an agent file. */
function relist(path: string, list: string): void {
  const text = readFileSync(path, 'utf8');
  expect(text).toMatch(LISTED);
  writeFileSync(path, text.replace(LISTED, list));
}

/** `value` reports unprotected helpers and names `files`, and no other agent file. */
function expectUnprotected(value: string | undefined, ...files: string[]): void {
  expect(value).toMatch(/^helpers-unprotected\b/);
  expect([...new Set(value!.match(/[\w-]+\.md\b/g))].sort()).toEqual(files.map((file) => basename(file)).sort());
}

describe('HEWPIN_PI goes by the helper files pi uses', () => {
  it.each<[string, Parameters<typeof installed>[0]]>([
    ['the global ones load the protections', {}],
    ["the repo's load them and the global ones do not", { globalFlags: NO_HOOK, repoFlags: [] }],
  ])('and reports protected helpers when %s', async (_what, flags) => {
    expect(await reported(installed(flags))).toBe('helpers-protected');
  });

  it("and names the repo's when they load no protections, although the global ones do", async () => {
    const installs = installed({ repoFlags: NO_HOOK });
    expectUnprotected(await reported(installs), ...GUARDED_ROLES.map(installs.repo.agentPath));
  });

  it.each(GUARDED_ROLES)('and names only the %s file when it alone loads none', async (role) => {
    const installs = installed();
    relist(installs.global.agentPath(role), '');
    expectUnprotected(await reported(installs), installs.global.agentPath(role));
  });

  it('and finds a helper by the name in its file, not by the name of the file', async () => {
    const installs = installed();
    const { agentPath, dir } = installs.repo;
    const own = join(dir, 'agents/my-own.md');
    mkdirSync(dirname(own), { recursive: true });
    const text = readFileSync(installs.global.agentPath('tester'), 'utf8').replace(LISTED, '');
    writeFileSync(agentPath('tester'), text.replace('name: hewpin-tester', 'name: somebody-else'));
    expect(await reported(installs)).toBe('helpers-protected');
    writeFileSync(own, text);
    expectUnprotected(await reported(installs), own);
  });

  it("and leaves out the repo's when pi starts in a folder below its top", async () => {
    const installs = installed({ repoFlags: NO_HOOK });
    const cwd = join(installs.repo.repo, 'below');
    mkdirSync(cwd);
    expect(await reported(installs, { cwd })).toBe('helpers-protected');
  });

  it('and reads the global ones from the agent folder the user moved', async () => {
    const installs = installed();
    const agentDir = join(installs.global.home, 'moved');
    renameSync(installs.global.dir, agentDir);
    expect(await reported(installs, { agentDir })).toBe('helpers-protected');
    relist(join(agentDir, 'agents/hewpin-reviewer.md'), '');
    expectUnprotected(await reported(installs, { agentDir }), installs.global.agentPath('reviewer'));
  });

  it.each(GUARDED_ROLES)('and does not report protected helpers when no file defines the %s', async (role) => {
    const installs = installed();
    rmSync(installs.global.agentPath(role));
    expect(await reported(installs)).not.toBe('helpers-protected');
  });

  // The fields a helper file can have: https://github.com/xuansontrinh/pi-extensions/blob/main/taskcrew/README.md (Agent profiles)
  it.each<[string, (extension: string) => string]>([
    ['beside another extension', () => 'extensions:\n  - ./guard.ts\n  - ../extensions/hewpin/tester.js\n'],
    ['in quotes', () => 'extensions:\n  - "../extensions/hewpin/tester.js"\n'],
    ['in an inline list', () => "extensions: ['./guard.ts', ../extensions/hewpin/tester.js]\n"],
    ['by its absolute path', (extension) => `extensions:\n  - ${join(extension, 'tester.js')}\n`],
  ])('and counts a protection listed %s', async (_how, list) => {
    const installs = installed();
    relist(installs.global.agentPath('tester'), list(installs.global.extension));
    expect(await reported(installs)).toBe('helpers-protected');
  });

  it.each([
    ['another extension', 'extensions:\n  - ./guard.ts\n'],
    ["another role's protection", 'extensions:\n  - ../extensions/hewpin/reviewer.js\n'],
    ["the main session's protection", 'extensions:\n  - ../extensions/hewpin/index.js\n'],
    ['an empty list', 'extensions: []\n'],
    ['a protection named only in its instructions', '---\n\nextensions:\n  - ../extensions/hewpin/tester.js\n\n---\n'],
  ])('and does not count %s', async (_what, list) => {
    const installs = installed();
    const path = installs.global.agentPath('tester');
    relist(path, list);
    expectUnprotected(await reported(installs), path);
  });
});

it('HEWPIN_PI stays unset while the hooks are switched off', async () => {
  const { global, repo } = installed();
  vi.stubEnv('HEWPIN_HOOKS', 'off');
  const { pi, seen } = await piSession(repo.repo, { home: global.home, others: [helperExtension()] });
  expect(seen()).toBeUndefined();
  await pi.replaceSession('reload');
  expect(seen()).toBeUndefined();
});
