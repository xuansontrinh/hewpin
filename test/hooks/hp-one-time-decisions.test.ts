import { beforeAll, describe, expect, it } from 'vitest';
import { context, contextTask, expectParts, listing } from './context-fixtures.js';
import { LARGE_BODY, bothTasks, reviewed, runIn } from './finished-work-fixtures.js';
import { hp } from './hp-save-helpers.js';
import { decide, show } from './task-folder-fixtures.js';

const STEP = 'one-time-choice';

const HELPERS = [['tester'], ['implementer'], ['reviewer', '--pass', 'blind'], ['reviewer', '--pass', 'change']];

const decideOnce = (repo: string) => decide(repo, `${STEP}\nrejected: other-step, because it is slow\n`, '--once');

function expectOnlyListed(text: string, id: string): void {
  expect(text).not.toContain(STEP);
  expect(listing(text, id), `${id} is named`).not.toEqual([]);
}

const mainSees = (repo: string) => expect(context(repo, 'main')).toContain(STEP);

describe.each<[string, (repo: string) => string]>([
  ['when it is recorded', decideOnce],
  [
    'later',
    (repo) => {
      const id = decide(repo, `${STEP}\nrejected: other-step, because it is slow\n`);
      hp(repo, ['edit', id, '--once']);
      return id;
    },
  ],
])('a decision labeled as a one-time step %s', (_when, record) => {
  let repo: string;
  let id: string;
  beforeAll(() => {
    ({ repo } = contextTask('build'));
    id = record(repo);
  });

  it.each(HELPERS.map((role) => [role.join(' '), role] as const))(
    'is only listed by its id for the %s',
    (_who, role) => {
      const text = context(repo, ...role);
      expectOnlyListed(text, id);
      expect(text).toContain('unlabeled-choice');
    },
  );

  it('is in full in the main starting context and in `show`', () => {
    mainSees(repo);
    expectParts(show(repo, id), [STEP, 'other-step']);
  });
});

describe('a one-time step in the main starting context', () => {
  it.each<[string, string[]]>([
    ['the next stage', ['stage', 'review']],
    ['a go-back', ['reopen', 'test', 'the tests miss a case']],
  ])('is only listed by its id once %s has begun, while `show` still prints it', (_what, begin) => {
    const { repo } = contextTask('build');
    const id = decideOnce(repo);
    mainSees(repo);
    hp(repo, begin);
    const text = context(repo, 'main');
    expectOnlyListed(text, id);
    expect(text).toContain('unlabeled-choice');
    expectParts(show(repo, id), [STEP, 'other-step']);
  });

  it('stays in full after a review round until the next one', () => {
    const { repo } = contextTask('build');
    reviewed(runIn(repo), 'fail', 'S2');
    const id = decideOnce(repo);
    mainSees(repo);
    reviewed(runIn(repo), 'fail', 'S2');
    expectOnlyListed(context(repo, 'main'), id);
  });

  it('is only listed when a decision of an earlier stage gets the label', () => {
    const { repo } = contextTask('test');
    const id = decide(repo, `${STEP}\n`);
    hp(repo, ['stage', 'build']);
    hp(repo, ['edit', id, '--once']);
    hp(repo, ['stage', 'review']);
    expectOnlyListed(context(repo, 'main'), id);
  });
});

it('a one-time step keeps its label when its tag, text or sub-lines are edited', () => {
  const { repo } = contextTask('build');
  const id = decideOnce(repo);
  hp(repo, ['edit', id, '--tag', 'overridden'], `reworded ${STEP}\n`);
  hp(repo, ['edit', id, '--sub-lines'], 'reason: new-reason\n');
  expectParts(show(repo, id), [`reworded ${STEP}`, 'new-reason']);
  expectOnlyListed(context(repo, 'implementer'), id);
});

it('a one-time step is treated alike in a task with a folder and in a single file', () => {
  const { folder, run, sameContexts } = bothTasks(LARGE_BODY);
  run(['stage', 'test']);
  const { id } = JSON.parse(
    run(['add', 'decision', '--tag', 'asked', '--once'], `${STEP}\nrejected: other-step, because it is slow\n`),
  );
  mainSees(folder);
  expectOnlyListed(context(folder, 'tester'), id);
  sameContexts();
  run(['stage', 'build']);
  expectOnlyListed(context(folder, 'main'), id);
  sameContexts();
});
