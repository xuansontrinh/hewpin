import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HEWPIN } from './hooks/helpers.js';
import { readRepoFile, readSkill } from './helpers.js';

const enforcement = readRepoFile('docs/enforcement.md');

const hp = (args: string) => new RegExp(String.raw`hewpin\.mjs" ${args}`);
const name = (words: string) => String.raw`"?${words}"?`;

const WRITER_STEPS: Record<string, RegExp[]> = {
  plan: [
    /hewpin\.mjs" start --profile[^\n]*<<'/,
    hp('add decision'),
    hp('add assumption'),
    hp('add question'),
    hp('add ac'),
    hp('add slice'),
    hp('add followup'),
    /--tag repro/,
    /--tag regression/,
    /--resolves/,
    hp(`section Goal`),
    hp(`section ${name('Bug report')}`),
    hp(`section ${name('Root cause')}`),
    hp(`section ${name('Notes for Done')}`),
    hp('set tier'),
    hp('set plan confirmed'),
    hp('set status dropped[^\\n]*--file'),
  ],
  test: [
    hp('add decision'),
    hp('add ac'),
    hp('edit [^\\n]*--test'),
    hp('mark S<n> tested'),
    hp('set status stopped'),
    hp(`section ${name('Bug report')}`),
  ],
  build: [hp('add decision'), hp(`section ${name('Root cause')}`)],
  review: [
    hp('add round'),
    hp('add finding'),
    hp('add sibling'),
    hp('add scope-change'),
    hp('add followup'),
    hp('add decision'),
    hp('mark S<n> passed'),
  ],
  done: [
    hp('add decision'),
    hp('add scope-change'),
    hp('set status done'),
    hp('set blocks\\b[^\\n]*(--unset[^\\n]*--file|--file[^\\n]*--unset)'),
  ],
  flow: [hp('set status dropped[^\\n]*--file'), hp('add decision'), hp(`section ${name('Notes for Done')}`)],
  park: [hp('section Goal\\b[^\\n]*--file'), hp('section Evidence\\b[^\\n]*--file')],
};

const WRITER_COMMANDS = ['set', 'add', 'mark', 'edit', 'section'];

describe.each(Object.entries(WRITER_STEPS))('%s skill', (skillName, steps) => {
  const body = readSkill(skillName);

  it.each(steps.map((step) => [step.source.replaceAll('\\', ''), step] as const))(
    'changes the task file with %s',
    (_label, step) => {
      expect(body).toMatch(step);
    },
  );

  it('never tells the agent to edit the task file by hand', () => {
    const instructions = body.replace('fix by hand', '').replace('never edited by hand', '');
    expect(instructions).not.toMatch(/by hand/);
  });

  it('passes user text to the writer on stdin, not inside double quotes', () => {
    if (/hewpin\.mjs" (?:add|edit|section)\b/.test(body)) expect(body).toContain("<<'");
    expect(body).not.toMatch(/hewpin\.mjs" (?:add|edit|section)\b[^\n]*"<[^"\n]*>"/);
  });
});

describe('skills that restart a task on a new base commit', () => {
  it.each(['plan', 'build', 'review'])('%s leaves the base commit line to start --force', (skillName) => {
    expect(readSkill(skillName)).not.toMatch(/update `base commit`/);
  });
});

describe('writer commands in the docs and the usage line', () => {
  it.each(WRITER_COMMANDS)('the usage line of hewpin.mjs lists %s', (command) => {
    const usage = readFileSync(HEWPIN, 'utf8')
      .match(/usage: hewpin\.mjs <([^>]+)>/)![1]!
      .split('|');
    expect(usage).toContain(command);
  });

  it.each(WRITER_COMMANDS)('enforcement doc has a paragraph on %s', (command) => {
    const paragraph = enforcement
      .split(/\n\s*\n/)
      .find((p) => new RegExp(String.raw`hewpin\.mjs ${command}\b`).test(p));
    expect(paragraph).toBeDefined();
  });
});
