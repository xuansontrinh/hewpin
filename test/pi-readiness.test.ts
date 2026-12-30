import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { lines, readContent, readRepoFile, readSkill } from './helpers.js';
import { contentCopy, expectNoTrouble } from './hooks/fake-pi.js';
import { makeBareRepo } from './hooks/helpers.js';
import { piTarget } from './pi-install-helpers.js';
import { SUPPORTS, helperExtension, piSession } from './pi-session-helpers.js';
import { itemsOf, sectionOf } from './skill-text.js';

type Answer = Record<string, unknown>;

/** A folder pi loads like a copy of Hewpin, holding only an extension that supports agent files' extensions. */
function helperExtensionFolder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'lw-pi-helpers-'));
  mkdirSync(join(dir, 'pi'));
  writeFileSync(
    join(dir, 'pi/index.js'),
    `export default (pi) => pi.events.on('subagents:capabilities', (query) => query.respond(${JSON.stringify(SUPPORTS)}));\n`,
  );
  return dir;
}

/** A home folder whose helper files load Hewpin's protections. */
let home: string;
beforeAll(() => {
  const target = piTarget('global');
  target.run(['init']);
  ({ home } = target);
});

const session = (options: Omit<Parameters<typeof piSession>[1], 'home'> = {}) =>
  piSession(makeBareRepo(), { ...options, home });

const protectedHelpers = async () => (await session({ others: [helperExtension()] })).seen();
const unconfirmedHelpers = async () => (await session()).seen();

describe('HEWPIN_PI in a pi session', () => {
  it('is not set without the Hewpin extension', async () => {
    const { seen } = await session({ copies: [helperExtensionFolder()] });
    expect(seen()).toBeUndefined();
    expect(await unconfirmedHelpers()).toBeTruthy();
  });

  it('tells whether an extension confirms that helpers load their protections', async () => {
    const [confirmed, unconfirmed] = [await protectedHelpers(), await unconfirmedHelpers()];
    expect(confirmed).toBeTruthy();
    expect(unconfirmed).toBeTruthy();
    expect(confirmed).not.toBe(unconfirmed);
  });

  it.each<[string, Answer]>([
    ['that it does not support them', { agentExtensions: false }],
    ['without naming them', {}],
  ])('counts an extension that answers %s as no confirmation', async (_what, answer) => {
    const { pi, seen } = await session({ others: [helperExtension(() => answer)] });
    expect(seen()).toBeTruthy();
    expect(seen()).toBe(await unconfirmedHelpers());
    expectNoTrouble(pi);
  });

  it('counts the confirmation of an extension that pi loads after hewpin', async () => {
    const { pi, seen } = await session({ copies: [contentCopy(), helperExtensionFolder()] });
    expect(seen()).toBeTruthy();
    expect(seen()).toBe(await protectedHelpers());
    expectNoTrouble(pi);
  });

  it('is the same with a global and a repo copy of hewpin', async () => {
    const { seen } = await session({
      copies: [contentCopy(), contentCopy()],
      others: [helperExtension()],
    });
    expect(seen()).toBeTruthy();
    expect(seen()).toBe(await protectedHelpers());
  });

  it.each(['new', 'reload'] as const)('follows a changed answer after a session replacement (%s)', async (reason) => {
    const [confirmed, unconfirmed] = [await protectedHelpers(), await unconfirmedHelpers()];
    let answer: Answer = SUPPORTS;
    const { pi, seen } = await session({ others: [helperExtension(() => answer)] });
    await pi.replaceSession(reason);
    expect(seen()).toBe(confirmed);
    answer = {};
    await pi.replaceSession(reason);
    expect(seen()).toBe(unconfirmed);
    answer = SUPPORTS;
    await pi.replaceSession(reason);
    expect(seen()).toBe(confirmed);
    expect(confirmed).not.toBe(unconfirmed);
    expectNoTrouble(pi);
  });
});

describe('what the workflow does with it in a pi session', () => {
  const rules = () => readContent('prompts/pi-sessions.md');
  const item = (...patterns: RegExp[]) => itemsOf(rules()).filter((text) => patterns.every((p) => p.test(text)));

  it.each(['flow', 'fix'])('the hooks check of the %s skill sends a pi session to the pi rules', (name) => {
    const [check] = lines(readSkill(name), 'Hooks check:');
    expect(check).toContain('{{HEWPIN_HOME}}/prompts/pi-sessions.md');
  });

  it('the pi rules name both values as the extension sets them', async () => {
    const quoted = [...rules().matchAll(/`([^`\n]+)`/g)].flatMap(([, code]) => code!.split(/[\s="']+/));
    expect(rules()).toContain('HEWPIN_PI');
    expect(quoted).toEqual(expect.arrayContaining([await protectedHelpers(), await unconfirmedHelpers()]));
  });

  it('warns when the protections are off, with the causes and the install command', () => {
    const [warning = ''] = item(/\bwarn/i, /not set|unset|empty/i);
    expect(warning).toMatch(/locked tests?/i);
    expect(warning).toMatch(/stop gate/i);
    expect(warning).toMatch(/context restore/i);
    expect(warning).toMatch(/top folder/i);
    expect(warning).toMatch(/trust/i);
    expect(warning).toContain('hewpin init');
  });

  it('stops before the first helper when no tool starts helpers, and says how to install one', () => {
    const [stop = ''] = item(/\bno tool\b/i, /\bstop\b/i);
    expect(stop).toMatch(/before the first helper/i);
    expect(stop).toMatch(/install/i);
    expect(stop).toContain('https://github.com/xuansontrinh/pi-extensions');
  });

  it('asks whether to go on when helpers would be unprotected', () => {
    const [question = ''] = item(/\bask\b/i, /unprotected/i);
    expect(question).toMatch(/\bgo on\b/i);
    expect(question).toMatch(/\bstop\b/i);
    expect(question).toMatch(/locked tests?/i);
  });
});

describe('the question about unprotected helpers is listed', () => {
  it.each([
    ['among the flow gates', () => sectionOf(readSkill('flow'), 'Gates: stop and wait for the user')],
    [
      'where the workflow docs say Hewpin stops',
      () => sectionOf(readRepoFile('docs/workflow.md'), 'Where Hewpin stops and waits for you'),
    ],
    ['in the dogfood checklist', () => readRepoFile('docs/dogfood-checklist.md')],
  ])('%s', (_where, list) => {
    expect(lines(list(), /^\s*- /, /\bpi\b/, /unprotected/i, /\bhelpers?\b/i)).not.toEqual([]);
  });
});
