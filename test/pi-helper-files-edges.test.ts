import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { GUARDED_ROLES } from './pi-install-helpers.js';
import { helperExtension, piSession } from './pi-session-helpers.js';

const agentFile = (role: string, { fields = 'description: d', list = `../extensions/hewpin/${role}.js` } = {}) =>
  `---\nname: hewpin-${role}\n${fields}\nextensions:\n  - ${list}\n---\n\nbody\n`;

/** A home folder with the protection and a protected agent file of each role, and an empty folder to start pi in. */
function folders() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'lw-pi-files-')));
  const [home, cwd] = [join(root, 'home'), join(root, 'repo')];
  const write = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  mkdirSync(cwd);
  const globalFile = (role: string) => join(home, `.pi/agent/agents/hewpin-${role}.md`);
  for (const role of GUARDED_ROLES) {
    write(join(home, `.pi/agent/extensions/hewpin/${role}.js`), '');
    write(globalFile(role), agentFile(role));
  }
  const seen = async () => (await piSession(cwd, { home, others: [helperExtension()] })).seen();
  return { home, cwd, write, globalFile, seen, repoFile: (name: string) => join(cwd, '.pi/agents', name) };
}

it.each<[string, (file: string) => string]>([
  ['with Windows line endings', (file) => file.replaceAll('\n', '\r\n')],
  ['with comments in the frontmatter', (file) => file.replace(/^(name: .*|extensions:|  - .*)$/gm, '$1 # a note')],
  ['with a list that is not indented', (file) => file.replace('  - ', '- ')],
  ['with a list over several lines in brackets', (file) => file.replace(/\n  - (.*)/, ' [\n  "$1",\n]')],
  [
    'with a list over several lines in brackets without quotes',
    (file) => file.replace(/\n  - (.*)/, ' [\n  ./guard.ts, # [a note]\n  $1\n]'),
  ],
  ['with a list in brackets below its key', (file) => file.replace(/  - (.*)/, '  [$1]')],
  ['with an item below its dash', (file) => file.replace('  - ', '  -\n    ')],
  ['with spaces after its values', (file) => file.replace(/^(name: .*|description: .*|  - .*)$/gm, '$1  ')],
  ['that names it from the home folder', (file) => file.replace('../', '~/.pi/agent/')],
])('an agent file %s loads its protection', async (_how, change) => {
  const { write, globalFile, seen } = folders();
  write(globalFile('tester'), change(agentFile('tester')));
  expect(await seen()).toBe('helpers-protected');
});

it('an agent file that lists a protection which is not there is reported', async () => {
  const { write, repoFile, seen } = folders();
  const file = write(repoFile('own.md'), agentFile('tester'));
  expect(await seen()).toBe(`helpers-unprotected: ${file}`);
});

it.each<[string, (file: string) => string]>([
  ['with spaces after its name', (file) => file.replace(/^name: .*$/m, '$&  ')],
  ['with its name on the next line', (file) => file.replace('name: ', 'name:\n  ')],
  ['with its description on the next line', (file) => file.replace('description: ', 'description:\n  ')],
  ['with a folded description', (file) => file.replace('description: ', 'description: >-\n  ')],
])('a file of the repo %s is used before the global one', async (_how, change) => {
  const { write, repoFile, seen } = folders();
  const file = write(repoFile('own.md'), change(agentFile('tester', { list: './x.ts' })));
  expect(await seen()).toBe(`helpers-unprotected: ${file}`);
});

it.each([
  ['an invalid file address', '\n  - file:///%zz'],
  ['a list in brackets that never ends', ' ["./x.ts'],
  ['no list', ' ./x.ts'],
])('an agent file with %s as its extensions is reported', async (_what, value) => {
  const { write, globalFile, seen } = folders();
  write(globalFile('tester'), agentFile('tester').replace(/\n  - .*/, value));
  expect(await seen()).toBe(`helpers-unprotected: ${globalFile('tester')}`);
});

it('a package that ends like the protection does not count as it', async () => {
  const { write, globalFile, seen } = folders();
  write(globalFile('tester'), agentFile('tester', { list: 'npm:hewpin/tester.js' }));
  expect(await seen()).toBe(`helpers-unprotected: ${globalFile('tester')}`);
});

it.each<[string, (made: ReturnType<typeof folders>) => void]>([
  [
    'has no description',
    ({ write, repoFile }) => write(repoFile('own.md'), agentFile('tester', { fields: 'model: m', list: './x.ts' })),
  ],
  ['has no frontmatter', ({ write, repoFile }) => write(repoFile('own.md'), 'name: hewpin-tester\n')],
  ['has another ending', ({ write, repoFile }) => write(repoFile('own.txt'), agentFile('tester', { list: './x.ts' }))],
  ['is a folder', ({ repoFile }) => mkdirSync(repoFile('own.md'), { recursive: true })],
  [
    'is a link to nothing',
    ({ cwd, repoFile }) => {
      mkdirSync(dirname(repoFile('own.md')), { recursive: true });
      symlinkSync(join(cwd, 'gone.md'), repoFile('own.md'), 'junction');
    },
  ],
  [
    'is a link to itself',
    ({ repoFile }) => {
      mkdirSync(dirname(repoFile('own.md')), { recursive: true });
      symlinkSync(repoFile('own.md'), repoFile('own.md'), 'junction');
    },
  ],
])('a file of the repo that %s is skipped for the global one', async (_what, make) => {
  const made = folders();
  make(made);
  expect(await made.seen()).toBe('helpers-protected');
});

it('a helper without an agent file is named by its own name', async () => {
  const { write, globalFile, seen } = folders();
  write(globalFile('reviewer'), agentFile('reviewer').replace('hewpin-reviewer', 'other'));
  expect(await seen()).toBe('helpers-unprotected: hewpin-reviewer (no agent file)');
});

it('a pi without hooks takes back what it inherited from the pi that started it', async () => {
  const { cwd, home } = folders();
  const { pi, seen } = await piSession(cwd, { home });
  vi.stubEnv('HEWPIN_PI', 'helpers-protected');
  vi.stubEnv('HEWPIN_HOOKS', 'off');
  await pi.replaceSession('new');
  expect(seen()).toBeUndefined();
});
