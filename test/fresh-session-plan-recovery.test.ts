import { expect, it } from 'vitest';
import { clauses, lines, readSkill } from './helpers.js';
import { TOLD_TO_WAIT } from './hooks/answered-question-fixtures.js';
import { context, expectParts } from './hooks/context-fixtures.js';
import { hp } from './hooks/hp-save-helpers.js';
import { largeSession, trailSession } from './hooks/progress-trail-fixtures.js';
import { sectionOf } from './skill-text.js';

const plan = readSkill('plan');
const proposal = sectionOf(plan, '6. Proposal');
const confirm = sectionOf(plan, '7. Confirm');
const offer = sectionOf(readSkill('flow'), 'Fresh session offer');

it('saves the entire approved proposal before the first plan write, even without a session choice', () => {
  const beforeWrites = `${proposal}\n${confirm.split(/\bset tier\b/)[0]}`;
  const [save] = lines(beforeWrites, 'save answer', /confirm|approv/i);
  expect(save).toMatch(
    /\b(?:every|each|all)\b[^.\n]{0,60}\b(?:confirmation|approval|proposal)|small[^.\n]*reopened|(?:with or without|regardless of)[^.\n]*(?:session|choice)/i,
  );
  expect(save).toMatch(/while (?:the )?[^.\n]{0,40}\bwaits?\b/i);
  expect(save).toMatch(
    /(?:whole|full|complete) (?:approved )?proposal|(?:approved )?plan as shown|settings[^\n]*criteria[^\n]*slices[^\n]*work items/i,
  );
  expect(save).toMatch(/session (?:choice|option)|chosen option|where to continue/i);
  const [wait] = lines(proposal, 'await-user "the plan proposal"');
  expect(wait).toBeDefined();
  expect(wait).not.toMatch(/before asking with a fresh session option|only[^.]*when[^.]*fresh session/i);
  const [recovery] = lines(
    sectionOf(plan, 'Setup'),
    /saved.*(?:proposal|confirmation)|(?:proposal|confirmation).*saved/i,
  );
  expect(recovery).toMatch(/\bConfirm\b/);
  expect(recovery).toMatch(/(?:only|remaining|missing|not yet)[^.\n]*(?:steps|writes|entries|recorded|written)/i);
  expect(recovery).toMatch(/(?:do not|without) ask(?:ing)? again/i);
});

it.each([
  { scenario: 'a small plan just approved', tier: 'small', reopened: false, partial: false, approval: 'Confirm' },
  {
    scenario: 'a standard plan after writing one entry',
    tier: 'standard',
    reopened: false,
    partial: true,
    approval: 'Confirm and continue in a fresh session',
  },
  {
    scenario: 'a reopened large plan after writing one entry',
    tier: 'large',
    reopened: true,
    partial: true,
    approval: 'Confirm',
  },
])(
  'restores $scenario with the approved content and the remaining Confirm steps',
  ({ tier, reopened, partial, approval }) => {
    const { repo } = tier === 'large' ? largeSession() : trailSession({ tier, plan: 'draft' });
    if (reopened) {
      hp(repo, ['stage', 'test']);
      hp(repo, ['stage', 'build']);
      hp(repo, ['reopen', 'plan', 'cover omitted ordering']);
    }
    const criterion = 'Exports load in source order';
    const module = 'src/imports.ts, loadImports';
    const test = 'test/imports.test.ts';
    const saved = [
      approval,
      `tier: ${tier}; profile: balanced; fix-round cap: 2; checks: npm test`,
      `Acceptance criteria: ${criterion}; interface: ${module}; test: ${test}`,
      ...(tier === 'large' ? ['Slice: Import graph'] : []),
      'Work item: Keep insertion order [src/imports.ts]',
    ].join('\n');
    hp(repo, ['await-user', 'the plan proposal']);
    hp(repo, ['save', 'answer'], saved);
    if (partial) hp(repo, ['add', 'ac', '--interface', module, '--test', test], criterion);

    const restored = context(repo, 'main');
    expect(hp(repo, ['saved', 'answers'])).toContain(saved);
    expectParts(restored, [saved], [TOLD_TO_WAIT]);
    expect(restored).toMatch(/\/hewpin-plan[^\n]*\bConfirm\b[^\n]*(?:do not|without) ask(?:ing)? again/i);
    const recorded = restored.split('## Acceptance criteria')[1]?.split('\n## ')[0];
    expect(recorded?.includes(criterion)).toBe(partial);
  },
);

it('writes Notes for Done and missing decisions before the standard Plan switch', () => {
  const recordSwitch = /await-user "switching to a fresh session"/;
  const beforeSwitch = `${confirm}\n${offer.split(recordSwitch)[0]}`;
  expect(beforeSwitch).toMatch(/section "Notes for Done" --append/);
  expect(beforeSwitch).toMatch(/add decision/);
  const noteRules = clauses(beforeSwitch).filter((line) =>
    /(?:save|write|run|take|do)[^.;]*(?:notes|steps? 1)|steps? 1[^.;]*(?:required|apply)/i.test(line),
  );
  expect(noteRules).toEqual(
    expect.arrayContaining([
      expect.stringMatching(
        /standard|(?:any|every) tier|(?:Plan|proposal)[^.;]*(?:switch|fresh session)|(?:switch|fresh session)[^.;]*(?:Plan|proposal)/i,
      ),
    ]),
  );
});

it('keeps the large-task notes even if the answer is to continue here', () => {
  expect(proposal.split('Then ask one question')[0]).toMatch(
    /on a large task[^\n]*save the handoff note before you ask/i,
  );
  expect(offer.split(/\bstage <test\|build\|review\|done>/)[0]).toMatch(
    /large task[^\n]*save the notes[^\n]*whether or not/i,
  );
});
