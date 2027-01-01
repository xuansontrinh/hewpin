import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readSkill } from './helpers.js';
import { TOLD_TO_WAIT } from './hooks/answered-question-fixtures.js';
import { expectParts } from './hooks/context-fixtures.js';
import { freshSession, piShellAt } from './hooks/conversation-fixtures.js';
import { copiedTask } from './hooks/copied-task.js';
import { commitAll } from './hooks/fingerprint-submodule-helpers.js';
import { git, runHp } from './hooks/helpers.js';
import { cloneOfNewOrigin } from './hooks/origin-helpers.js';
import { hp } from './hooks/session-fixtures.js';
import { layoutTask, startedTask } from './hooks/task-file-fixtures.js';
import { itemsOf, sectionOf } from './skill-text.js';

const PULLED = 'pulled.test.ts';
const OTHER = 'unchanged.test.ts';
const APPROVAL = 'Include the upstream timeout correction';
const roomy = piShellAt(20_000, 400_000, 'pi-fresh');
const long = piShellAt(350_000);

function approvedPull(stage: 'build' | 'review') {
  return copiedTask(`approved pull in ${stage}`, () => {
    const { repo } = startedTask(layoutTask());
    for (const file of [PULLED, OTHER]) writeFileSync(join(repo, file), 'original\n');
    commitAll(repo, 'add test files');
    const upstream = cloneOfNewOrigin(repo);
    hp(repo, ['stage', 'test'], long);
    hp(repo, ['lock', PULLED, OTHER], long);
    hp(repo, ['stage', 'build'], long);
    hp(repo, ['stage', 'test'], long);
    writeFileSync(join(repo, OTHER), 'unrelated local edit\n');
    hp(repo, ['lock', OTHER], long);
    hp(repo, ['stage', stage], long);
    writeFileSync(join(upstream, PULLED), 'upstream correction\n');
    commitAll(upstream, 'correct the timeout test');
    git(upstream, ['push', '-q']);
    git(repo, ['pull', '--ff-only', '-q']);
    hp(repo, ['keep-base', '--pulled', '--reason', APPROVAL], long);
    return repo;
  });
}

it.each(['build', 'review'] as const)(
  'uses the shared fresh session offer before %s starts Test for a pull',
  (stage) => {
    const step = itemsOf(sectionOf(readSkill(stage), 'Setup')).find((item) =>
      item.includes('a pulled commit changed those locked tests'),
    );
    expect(step).toBeDefined();
    expect(step!.split(/\/hewpin-test\b|\b(?:enter|spawn|start|launch) (?:the )?tester\b/i)[0]).toMatch(
      /fresh session offer/i,
    );
  },
);

it.each(['build', 'review'] as const)(
  'recovers the approved pull from %s through a fresh session and a re-lock',
  (stage) => {
    const repo = approvedPull(stage);
    const role = stage === 'build' ? 'implementer' : 'reviewer';
    expect(JSON.parse(hp(repo, ['brief', role], long).stdout).pulledLocks).toEqual([PULLED]);
    hp(repo, ['reopen', 'test', stage === 'review' ? `${APPROVAL}; then back to Review` : APPROVAL], long);
    expect(freshSession(repo, 'test', long)).toMatchObject({ ask: true });
    hp(repo, ['await-user', 'fresh session offer'], long);
    hp(repo, ['save', 'answer'], long, 'Fresh session');
    hp(repo, ['resume'], long);
    hp(repo, ['await-user', 'switching to a fresh session'], long);

    const resumed = hp(repo, ['context', 'main'], roomy).stdout;
    expectParts(resumed, ['/hewpin-test'], [TOLD_TO_WAIT]);
    expect(JSON.parse(hp(repo, ['brief', 'tester'], roomy).stdout).pulledLocks).toEqual([PULLED]);
    hp(repo, ['resume'], roomy);
    hp(repo, ['lock', PULLED], roomy);

    const resumedAfterLock = hp(repo, ['context', 'main', '--restore'], roomy).stdout;
    const briefAfterLock = hp(repo, ['brief', 'tester'], roomy).stdout;
    const recovery = `${resumedAfterLock}\n${briefAfterLock}`;
    expectParts(recovery, [APPROVAL, PULLED], [TOLD_TO_WAIT]);
    expect(recovery).toMatch(new RegExp(`(?:return|back|next(?: stage|Stage))[^\\n]{0,40}\\b${stage}\\b`, 'i'));
    expect(JSON.parse(hp(repo, ['accept-locks', '--reason', APPROVAL, PULLED], roomy).stdout).accepted).toEqual([
      PULLED,
    ]);
    hp(repo, ['stage', stage], roomy);
    const locks = JSON.parse(runHp(repo, ['check-locks']).stdout);
    expect(locks.changed).toEqual([]);
    expect(locks.lockedAfterBuild).toEqual([OTHER]);
    expect(locks.accepted).toContainEqual({ path: PULLED, reason: APPROVAL });
  },
);

it('checks and re-locks only the paths from the approved pull', () => {
  const setup = sectionOf(readSkill('test'), 'Setup');
  const step = setup.split('\n').find((line) => /pulledLocks/.test(line) && /re-lock/.test(line));
  expect(step).toMatch(/only what the pull broke/i);
  expect(step).toMatch(/every other locked test stays untouched/i);
});
