import { describe, expect, it } from 'vitest';
import { runHp } from './helpers.js';
import { WRITER_BODY, sectionOf, taskText, write, writerTask } from './hp-write-helpers.js';
import { label, sectionLines } from './origin-label-fixtures.js';

const PLANNED = label('Planner', 'first plan');
const SHORT = 'Which cache?';
const LONG = 'Which cache? And for how long?';
const UNLABELED = 'Other thing?';

const taskAsking = (...questions: string[]) =>
  writerTask(
    WRITER_BODY.replace(
      /## ❓ Open questions[\s\S]*$/,
      () => `## ❓ Open questions\n\n${questions.map((q) => `- ${q} — pending\n`).join('')}`,
    ),
  ).repo;

const openLines = (repo: string) => sectionLines(repo, 'Open questions').filter(Boolean);

const resolve = (type: 'decision' | 'assumption', text: string) => {
  const tag = type === 'decision' ? 'asked' : 'confirmed';
  return ['add', type, '--tag', tag, '--resolves', text];
};

describe('add --resolves', () => {
  const asked = [`${PLANNED} ${LONG}`, `${PLANNED} ${SHORT}`, UNLABELED];
  const without = (question: string) => asked.filter((q) => q !== question).map((q) => `- ${q} — pending`);

  it('removes the question that equals the text, however written, not a longer one that begins the same way', () => {
    for (const given of [SHORT, `${PLANNED} ${SHORT}`, `${SHORT} — pending`, `${PLANNED} ${SHORT} — pending`]) {
      const repo = taskAsking(...asked);
      write(repo, resolve('decision', given), 'the answer\n');
      expect(openLines(repo), given).toEqual(without(`${PLANNED} ${SHORT}`));
    }
  });

  it.each([
    ['decision', 'Other', UNLABELED],
    ['assumption', 'Which cache? And', `${PLANNED} ${LONG}`],
    ['decision', `${PLANNED} Which cache? And for`, `${PLANNED} ${LONG}`],
  ] as const)('by add %s removes the only question that begins with "%s"', (type, given, removed) => {
    const repo = taskAsking(...asked);
    const text = write(repo, resolve(type, given), 'the answer\n');
    expect(openLines(repo)).toEqual(without(removed));
    expect(sectionOf(text, type === 'decision' ? 'Decisions' : 'Assumptions')).toContain('the answer');
  });
});

describe('add --resolves without exactly one question to resolve', () => {
  const asked = ['Which store should it use?', 'Which cache should it use?', 'Who reads it?'];

  function expectRefusedListing(questions: string[], given: string): void {
    const repo = taskAsking(...questions);
    const before = taskText(repo);
    const r = runHp(repo, resolve('decision', given), 'the answer\n');
    expect(r.code, r.stdout).toBe(1);
    for (const question of questions) expect(r.stderr).toContain(question);
    expect(taskText(repo)).toBe(before);
  }

  it.each([
    ['no question begins with it', 'Never asked?'],
    ['it is only inside a question', 'cache should'],
    ['several questions begin with it', 'Which'],
    ['it is empty', ''],
  ])('lists every open question and writes nothing when %s', (_name, given) => {
    expectRefusedListing(asked, given);
  });

  it('refuses an empty text also when only one question is open', () => {
    expectRefusedListing([SHORT], '');
  });

  it('says that none is open when there is no open question', () => {
    const repo = taskAsking();
    const before = taskText(repo);
    const r = runHp(repo, resolve('decision', SHORT), 'the answer\n');
    expect(r.code, r.stdout).toBe(1);
    expect(r.stderr).toMatch(/\b(none|no question|no open question) is open\b|there (is|are) no open questions?\b/i);
    expect(taskText(repo)).toBe(before);
  });
});

describe('resolving a question of more than one line', () => {
  it.each([0, 1, 2])('removes all the lines of question %i and leaves the other questions whole', (resolved) => {
    const repo = taskAsking();
    const names = ['Which cache?', 'Which store?', 'Who reads it?'];
    for (const name of names) write(repo, ['add', 'question'], `${name}\nwhy ${name}\nwho answers ${name}\n`);
    const before = openLines(repo);
    expect(before).toHaveLength(9);
    write(repo, resolve('decision', names[resolved]!), 'the answer\n');
    expect(openLines(repo)).toEqual(before.filter((_, at) => Math.floor(at / 3) !== resolved));
  });
});
