import { expect, it } from 'vitest';
import { clauses, lines, readSkill } from './helpers.js';
import { itemsOf, sectionOf } from './skill-text.js';

const flow = readSkill('flow');
const offer = sectionOf(flow, 'Fresh session offer');
const review = readSkill('review');
const outcome = sectionOf(review, 'Outcome');
const SHARED_OFFER = /fresh session offer/i;

it('does not recommend switching and then proceed when the handoff does not ask', () => {
  const noAsk = itemsOf(offer).find((item) => /(?:when|if) `ask` is false/i.test(item)) ?? '';
  const beforeWait = noAsk.split(/\n\s*(?:when|if) `ask` is true/i)[0]!;
  const recommendations = clauses(beforeWait).filter(
    (clause) =>
      /\brecommend (?:it|switching|a fresh session)\b/i.test(clause) && !/\b(?:not|never) recommend\b/i.test(clause),
  );
  expect(recommendations).toEqual([]);
});

it('records the fresh session wait before asking and stops the turn before acting on either answer', () => {
  const question = offer.split('await-user "fresh session offer"')[1]?.split(/\n\s*-\s*(?:\*\*)?Continue here\b/i)[0];
  expect(question).toMatch(/\bask\b[\s\S]*continue here or in a fresh session/i);
  expect(question).toMatch(
    /\bend (?:this|the|your) turn\b|\bstop and wait\b|\bdo not (?:continue|enter|start|launch)\b/i,
  );
});

it('resumes into the saved next stage after the choice without asking again', () => {
  const resume = sectionOf(flow, 'Resume');
  expect(resume).toContain('context main');
  expect(resume).toMatch(/next step/i);
  expect(resume).toMatch(/saved answer[^.\n]*(?:not|never) asked again|saved answer[^.\n]*without asking/i);
  expect(lines(offer, /^\s*-.*Continue here/i, /\bresume\b/, /go on|continue/i)).not.toEqual([]);
  expect(lines(offer, /^\s*-.*Fresh session/i, /\bend (?:this|the|your) turn\b/i)).not.toEqual([]);
});

it('reuses the fresh session choice from the Plan proposal at the handoff', () => {
  const plan = readSkill('plan');
  const proposal = sectionOf(plan, '6. Proposal');
  const confirm = sectionOf(plan, '7. Confirm');
  expect(proposal).toMatch(/confirm and continue here/i);
  expect(proposal).toMatch(/confirm and continue in a fresh session/i);
  expect(
    lines(
      `${confirm}\n${offer}`,
      /\b(?:proposal|plan|confirmation)\b/i,
      /\b(?:answer|choice)\b/i,
      /\b(?:reuse|honou?r|act on|already)\b|(?:without|do not) ask(?:ing)? again/i,
    ),
  ).not.toEqual([]);
});

it.each([
  ['test', /Build.*next stage/i],
  ['build', /Review.*next stage/i],
])('%s routes its next stage through the shared offer', (skill, target) => {
  expect(lines(sectionOf(readSkill(skill), 'Steps'), SHARED_OFFER, target)).not.toEqual([]);
});

it('routes a failed review through the shared offer before the fix-round Build', () => {
  const fixRound = itemsOf(outcome).find((item) => item.startsWith('- Any other **Blocking** left'));
  expect(fixRound).toMatch(/fresh session offer[\s\S]*Build as the next stage[\s\S]*\/hewpin-build/i);
});

it.each(['outside', 'inside'])('routes picked minor findings %s locked tests through the shared offer', (place) => {
  const picked = lines(outcome, new RegExp(`^\\s*- Picked, ${place} (?:a )?locked tests?\\b`, 'i'));
  expect(picked).toHaveLength(1);
  expect(picked[0]).toMatch(/fresh session offer|after a pass/i);
  expect(
    lines(sectionOf(review, 'After a pass'), /picked only minor findings/i, /\bTest\b/, /\bBuild\b/, SHARED_OFFER),
  ).not.toEqual([]);
});

it('does not ask or recommend switching before Done', () => {
  expect(
    lines(
      offer,
      /\bDone\b/i,
      /\b(?:skip|omit) (?:the |this )?offer\b|\b(?:no|never|not|without) (?:a |an |the |any )?(?:fresh[- ]session )?(?:offer|question|ask|recommend)/i,
    ),
  ).not.toEqual([]);
});
