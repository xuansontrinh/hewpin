import { describe, it } from 'vitest';
import { TOLD_TO_WAIT } from './answered-question-fixtures.js';
import { expectParts } from './context-fixtures.js';
import { piShellAt } from './conversation-fixtures.js';
import { copiedTask } from './copied-task.js';
import { refusesWith } from './refusal-helpers.js';
import { hp } from './session-fixtures.js';
import { layoutTask, startedTask } from './task-file-fixtures.js';

const OFFER = 'fresh session offer';
const original = piShellAt(350_000);
const buildTask = () =>
  copiedTask('task in Build before a handoff', () => {
    const { repo } = startedTask(layoutTask());
    hp(repo, ['stage', 'build']);
    return repo;
  });

const nextContext = (repo: string, env: NodeJS.ProcessEnv, ...flags: string[]) =>
  hp(repo, ['context', 'main', ...flags], env).stdout;

const handoffs = [
  { next: 'review', command: ['stage', 'review'], current: 300_000 },
  { next: 'test', command: ['reopen', 'test', 'Correct the locked test'], current: 260_000 },
];

describe.each(handoffs)('interrupted handoff to $next before the offer is shown', ({ next, command, current }) => {
  it('rechecks at the threshold after a switch and uses the saved choice only once', () => {
    const repo = buildTask();
    hp(repo, [...command, '--handoff', 'check'], original);

    const switched = piShellAt(current, 400_000, 'resumed-pi');
    expectParts(nextContext(repo, switched, '--restore'), [OFFER, TOLD_TO_WAIT, 'projected size: 320000 tokens']);
    expectParts(nextContext(repo, switched), [OFFER, TOLD_TO_WAIT], [`Continue /hewpin-${next}`]);
    hp(repo, ['save', 'answer'], switched, 'Continue here');
    expectParts(nextContext(repo, switched), ['saved answer', 'Continue here'], [TOLD_TO_WAIT]);
    hp(repo, ['resume'], switched);
    expectParts(nextContext(repo, switched), [`Continue /hewpin-${next}`], [OFFER, TOLD_TO_WAIT]);
  });

  it('does not need an answer below the threshold after compaction', () => {
    const repo = buildTask();
    hp(repo, [...command, '--handoff', 'check'], original);

    const compacted = piShellAt(current - 1);
    expectParts(
      nextContext(repo, compacted, '--restore'),
      [`Continue /hewpin-${next}`, 'no answer is needed'],
      [TOLD_TO_WAIT],
    );
    hp(repo, ['resume'], compacted);
    expectParts(nextContext(repo, original), [`Continue /hewpin-${next}`], [OFFER, TOLD_TO_WAIT]);
  });
});

it.each(['test', 'build', 'review'])('does not open an offer on a same-stage %s retry', (stage) => {
  const repo = buildTask();
  hp(repo, ['stage', stage]);
  hp(repo, ['stage', stage], original);
  expectParts(nextContext(repo, original), [`Continue /hewpin-${stage}`], [OFFER, TOLD_TO_WAIT]);
});

it('opens an offer for a new Review even though the recorded stage has the same name', () => {
  const repo = buildTask();
  hp(repo, ['stage', 'review']);
  hp(repo, ['verdict', 'pass', '--round', '1']);
  hp(repo, ['stage', 'review', '--handoff', 'check'], original);
  expectParts(nextContext(repo, original), [OFFER, TOLD_TO_WAIT], ['Continue /hewpin-review']);
});

it.each(handoffs)('refuses an unknown handoff choice for $next', ({ command }) => {
  refusesWith(buildTask(), [...command, '--handoff', 'later'], /--handoff takes check/);
});

it.each([
  ['here', 'Confirm and continue here'],
  ['fresh', 'Confirm and continue in a fresh session'],
])('honors Plan’s choice of %s if interrupted at the handoff', (choice, answer) => {
  const { repo } = startedTask(layoutTask());
  hp(repo, ['await-user', 'the plan proposal'], original);
  hp(repo, ['save', 'answer'], original, answer);
  hp(repo, ['stage', 'test', '--handoff', choice], original);
  const switching = 'The user chose a fresh session';
  if (choice === 'fresh') {
    expectParts(nextContext(repo, original), [switching, 'do not ask again'], [OFFER, TOLD_TO_WAIT]);
  } else {
    expectParts(nextContext(repo, original), ['Continue /hewpin-test'], [switching, OFFER, TOLD_TO_WAIT]);
  }
  expectParts(
    nextContext(repo, piShellAt(350_000, 400_000, 'resumed-pi')),
    ['Continue /hewpin-test'],
    [switching, OFFER, TOLD_TO_WAIT],
  );
});
