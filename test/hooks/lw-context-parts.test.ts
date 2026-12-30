import { beforeAll, describe, expect, it } from 'vitest';
import { GOAL, context, contextTask, expectParts, nextStep } from './context-fixtures.js';
import { MANY_DECISIONS, PART_LIMIT, contextParts, expectPartsFit } from './context-parts.js';
import { occurrences } from './fake-pi.js';
import { finding, lw, saveFindings } from './lw-save-helpers.js';
import { refusesWith } from './refusal-helpers.js';

const CRITERIA = [
  '- AC2 second-slice-behavior\n  - interface: src/two.ts\n  - test: test/two.test.ts',
  '- AC3 also-second-behavior',
];
const SETTINGS = ['tier: large', '`npm run verify-all`'];
const REST = ['second-open-item', '- D2 🙋 [asked] unlabeled-choice', '- assumptions: A1'];

const ROLES: [string, 'test' | 'build' | 'review', string[]][] = [
  ['main thread', 'build', ['main']],
  ['tester', 'test', ['tester']],
  ['implementer', 'build', ['implementer']],
  ['blind reviewer', 'review', ['reviewer', '--pass', 'blind']],
  ['change reviewer', 'review', ['reviewer', '--pass', 'change']],
];

const longTask = (stage: 'test' | 'build' | 'review') =>
  contextTask(stage, { extraDecisions: MANY_DECISIONS.flat() }).repo;

/** The state tool's own words about a part that does not exist, not its refusal of an unknown flag. */
const noPart = (part: string) => new RegExp(`^(?!.*\\bunused\\b).*\\bpart '?${part}\\b`);

describe('a starting context that is too long for one part', () => {
  let repo: string;
  beforeAll(() => {
    repo = longTask('build');
    saveFindings(repo, [finding('src/a.ts:3', 'alpha')]);
    lw(repo, ['save', 'note'], 'Half done: marker-note\n');
  });

  it.each(ROLES)('gives the %s every entry whole and once, in parts under the limit', (_who, stage, args) => {
    const parts = contextParts(longTask(stage), ...args);
    expect(parts.length).toBeGreaterThan(1);
    expectPartsFit(parts);
    for (const lines of MANY_DECISIONS) {
      const entry = lines.join('\n');
      expect(
        parts.filter((part) => part.includes(entry)),
        entry,
      ).toHaveLength(1);
    }
    const [first] = parts;
    expectParts(first!, [...SETTINGS, ...GOAL, ...CRITERIA]);
    const all = parts.join('\n');
    for (const text of [...GOAL, ...CRITERIA, ...REST]) expect(occurrences(all, text), text).toBe(1);
  });

  it('gives the main thread its saved texts too', () => {
    expectParts(contextParts(repo, 'main').join('\n'), ['proof-alpha', 'marker-note']);
  });

  it('starts with the next step, then the goal, then the criteria', () => {
    expect(nextStep(repo)).toContain('/hewpin-build');
    const [first] = contextParts(repo, 'main');
    const places = [nextStep(repo)!, GOAL[0]!, CRITERIA[0]!, 'choice-0 '].map((text) => first!.indexOf(text));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it('is printed from its first part when no part is named', () => {
    expect(context(repo, 'tester')).toBe(context(repo, 'tester', '--part', '1'));
  });

  it.each(['0', '99', '-1', '1.5', 'two'])('refuses part %s, which it does not have', (part) => {
    refusesWith(repo, ['context', 'main', '--part', part], noPart(part));
  });
});

describe('an entry longer than a part', () => {
  it('is cut between its lines, and none of them is lost', () => {
    const goal = Array.from({ length: 900 }, (_, i) => `goal line ${i}: the widget must also work without a network.`);
    const parts = contextParts(contextTask('build', { goal: goal.join('\n') }).repo, 'main');
    expect(parts.length).toBeGreaterThan(1);
    expectPartsFit(parts);
    const all = parts.join('\n');
    expect(goal.filter((line) => occurrences(all, line) !== 1)).toEqual([]);
    expectParts(all, [...CRITERIA, 'unlabeled-choice']);
  });

  it('is cut also when it is a single line, and nothing of it is lost', () => {
    const { repo } = contextTask('build', { extraDecisions: [`- D7 🙋 [asked] ${'§'.repeat(70_000)}`] });
    const parts = contextParts(repo, 'implementer');
    expectPartsFit(parts);
    expect(occurrences(parts.join(''), '§')).toBe(70_000);
    expectParts(parts.join('\n'), [...GOAL, ...CRITERIA, 'unlabeled-choice']);
  });
});

describe('the length at which parts begin', () => {
  let repo: string;
  /** Sets a goal that gives the tester a starting context of `length` characters. */
  const ofLength = (length: number) => {
    const setGoal = (text: string) => lw(repo, ['section', 'Goal', '--set'], `${text}\n`);
    setGoal('x');
    setGoal('x'.repeat(1 + length - context(repo, 'tester').length));
  };
  beforeAll(() => {
    ({ repo } = contextTask('test'));
  });

  it('leaves a context just below the limit whole, without a part to read', () => {
    ofLength(PART_LIMIT - 10);
    const text = context(repo, 'tester');
    expect(text).toHaveLength(PART_LIMIT - 10);
    expect(text).not.toContain('--part');
    refusesWith(repo, ['context', 'tester', '--part', '2'], noPart('2'));
  });

  it('prints a context just above it in parts', () => {
    ofLength(PART_LIMIT + 10);
    const parts = contextParts(repo, 'tester');
    expect(parts.length).toBeGreaterThan(1);
    expectPartsFit(parts);
  });
});
