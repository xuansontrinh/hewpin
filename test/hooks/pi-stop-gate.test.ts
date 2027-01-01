import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { expectNoTrouble, occurrences, startPi } from './fake-pi.js';
import { makeBareRepo, makeRepo, runHp } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { buildTask, status } from './stop-gate-helpers.js';

const GATE =
  'hewpin: no passing review for the current code. Run /hewpin-review (or finish the fix loop) before stopping.';

function reviewedTask(): string {
  const repo = buildTask('review');
  hp(repo, ['verdict', 'pass', '--round', '1']);
  return repo;
}

/** An extension of the user that answers each end of a run with `answer`. */
const answering = (answer: (event: any) => unknown) => (pi: any) => pi.on('agent_before_settle', answer);

const answerWait = (answer: () => unknown) => (pi: any) =>
  pi.events.on('background:will-resume', ({ respond }: { respond: (value: unknown) => void }) => respond(answer()));

describe('the end of a pi run without a passing review', () => {
  it.each(['build', 'review'])('goes on with the reason, at most 3 times in %s', async (stage) => {
    const repo = buildTask(stage);
    const pi = await startPi(repo);
    await pi.prompt();
    expect(pi.continuedWith).toEqual([GATE, GATE, GATE]);
    expect(pi.modelCalls.map((call) => occurrences(call, GATE))).toEqual([0, 1, 2, 3]);
    expect(status(repo).stopBlocks).toBe(3);
    await pi.prompt();
    expect(pi.continuedWith).toHaveLength(3);
    expect(pi.errors).toEqual([]);
    expect(pi.dialogs).toEqual([]);
  });

  it('keeps earlier stop blocks when any extension confirms the current wait', async () => {
    const repo = buildTask();
    let checks = 0;
    const pi = await startPi(repo, {
      others: [answerWait(() => ({ willResume: ++checks === 2 })), answerWait(() => ({ willResume: false }))],
    });
    await pi.prompt();
    expect(pi.continuedWith).toEqual([GATE]);
    expect(status(repo).stopBlocks).toBe(1);
    expectNoTrouble(pi);
  });

  it('suppresses the stop-gate limit warning only while a background wait is confirmed', async () => {
    const repo = buildTask();
    let checks = 0;
    const pi = await startPi(repo, { others: [answerWait(() => ({ willResume: ++checks === 4 }))] });
    await pi.prompt();
    expect(pi.continuedWith).toEqual([GATE, GATE, GATE]);
    expect(status(repo).stopBlocks).toBe(3);
    expectNoTrouble(pi);

    await pi.prompt();
    expect(pi.continuedWith).toHaveLength(3);
    expect(pi.warnings).toEqual(['hewpin: stop-gate limit reached; review gate NOT satisfied.']);
  });

  it('does not count an inherited property as a wait confirmation', async () => {
    const repo = buildTask();
    const pi = await startPi(repo, { others: [answerWait(() => Object.create({ willResume: true }))] });
    await pi.prompt();
    expect(pi.continuedWith).toEqual([GATE, GATE, GATE]);
  });

  it('goes on again in the next stage', async () => {
    const repo = buildTask();
    const pi = await startPi(repo);
    await pi.prompt();
    hp(repo, ['stage', 'review']);
    await pi.prompt();
    expect(pi.continuedWith).toHaveLength(6);
  });

  it('goes on when the code changed after the review passed', async () => {
    const repo = reviewedTask();
    const pi = await startPi(repo);
    writeFileSync(join(repo, 'a.txt'), 'changed\n');
    await pi.prompt();
    expect(pi.continuedWith[0]).toBe(GATE);
  });

  it('goes on in print mode', async () => {
    const pi = await startPi(buildTask(), { hasUI: false });
    await pi.prompt();
    expect(pi.continuedWith).toEqual([GATE, GATE, GATE]);
  });

  it('keeps what another extension adds to the conversation', async () => {
    const note = { type: 'custom_message', customType: 'other', content: 'note of another extension', display: true };
    const pi = await startPi(buildTask(), { others: [answering((e) => ({ entries: [...e.entries, note] }))] });
    await pi.prompt();
    expect(pi.continuedWith[0]).toContain(note.content);
    expect(pi.continuedWith[0]).toContain(GATE);
  });
});

describe('a pi run ends normally', () => {
  const ENDINGS: [when: string, repo: () => string][] = [
    ['with a passing review for the current code', reviewedTask],
    [
      'while the task waits for the user',
      () => {
        const repo = buildTask();
        hp(repo, ['await-user', 'pick a color']);
        return repo;
      },
    ],
    ['before Build', () => buildTask('test')],
    ['without a task', makeRepo],
    ['in a repository without hewpin', makeBareRepo],
  ];

  it.each(ENDINGS)('%s', async (_when, repo) => {
    const pi = await startPi(repo());
    await pi.prompt();
    expect(pi.continuedWith).toEqual([]);
    expect(pi.modelCalls).toHaveLength(1);
    expectNoTrouble(pi);
  });

  it.each(['build', 'review'])(
    'in every helper session in %s, without using up the tries of the main session',
    async (stage) => {
      const repo = buildTask(stage);
      for (const entry of ['tester', 'implementer', 'reviewer']) {
        const pi = await startPi(repo, { entry });
        await pi.prompt();
        expect(pi.continuedWith, entry).toEqual([]);
        expectNoTrouble(pi);
      }
      expect(runHp(repo, ['status', '--history']).stdout).not.toContain('stop-blocked');
      const main = await startPi(repo);
      await main.prompt();
      expect(main.continuedWith).toHaveLength(3);
    },
  );

  it('unless another extension lets it go on', async () => {
    let asked = false;
    const once = answering(() => (asked ? undefined : { continue: (asked = true) }));
    const pi = await startPi(reviewedTask(), { others: [once] });
    await pi.prompt();
    expect(pi.continuedWith).toEqual(['']);
  });
});
