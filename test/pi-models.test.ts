import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, readConfig } from '../src/core/config.js';
import { readContent } from './helpers.js';
import { installedByEarlierVersion, piFields, piTarget, ROLES } from './pi-install-helpers.js';

const DEFAULTS = { scout: 'sol', tester: 'sol', implementer: 'sol', reviewer: 'astra' };

function configFile(models: object): string {
  const path = join(mkdtempSync(join(tmpdir(), 'lw-pi-config-')), 'config.json');
  writeFileSync(path, JSON.stringify({ models }));
  return path;
}

describe('models.pi', () => {
  it.each([
    ['DEFAULT_CONFIG', () => DEFAULT_CONFIG],
    ['default-config.json', () => JSON.parse(readContent('hooks/default-config.json'))],
  ])('is astra for the reviewer and sol for the other roles in %s', (_name, load) => {
    expect(load().models.pi).toEqual(DEFAULTS);
  });

  it.each([
    ['a missing config.json', () => join(tmpdir(), 'no-such-folder/config.json')],
    ['a config.json without it', () => configFile({ codex: { reviewer: 'astra' } })],
  ])('has the defaults for %s', (_name, path) => {
    expect(readConfig(path()).models.pi).toMatchObject(DEFAULTS);
  });

  it.each(ROLES)('has the default for the %s when only the other roles are set', (role) => {
    const { [role]: _left, ...others } = Object.fromEntries(ROLES.map((r) => [r, 'openai/gpt-6.2-sol']));
    expect(readConfig(configFile({ pi: others })).models.pi).toMatchObject({
      ...others,
      [role]: DEFAULTS[role as keyof typeof DEFAULTS],
    });
  });
});

describe('the model line of a pi agent file', () => {
  const FULL = {
    scout: 'gpt-6.2-sol',
    tester: 'openai/chat-latest',
    implementer: 'anthropic/claude-opus-5-6',
    reviewer: 'claude-fable-5',
  };
  const NONE = Object.fromEntries(ROLES.map((role) => [role, undefined]));

  /** A repo with `pi` as its models.pi, and the model line of each agent file after `command`. */
  function install() {
    const target = piTarget('repo');
    const { repo, run, agent } = target;
    mkdirSync(join(repo, '.hewpin'));
    const after = (command: string, pi: object) => {
      writeFileSync(join(repo, '.hewpin/config.json'), JSON.stringify({ models: { pi } }));
      run([command]);
      return Object.fromEntries(ROLES.map((role) => [role, piFields(agent(role)).model]));
    };
    return { target, after };
  }

  it('is left out for a full name, a family name and inherit', () => {
    const { after } = install();
    expect(after('init', FULL)).toEqual(NONE);
    expect(after('update', { scout: 'inherit', tester: 'opus', implementer: 'sol', reviewer: 'fable' })).toEqual(NONE);
  });

  it('is removed by update from the files of an older install', () => {
    const { target, after } = install();
    after('init', FULL);
    // An older install wrote the line.
    for (const role of ROLES) {
      const old = target.agent(role).replace('---\n', `---\nmodel: ${FULL[role as keyof typeof FULL]}\n`);
      installedByEarlierVersion(target, 'repo', target.agentPath(role), old);
    }
    expect(after('update', FULL)).toEqual(NONE);
  });
});
