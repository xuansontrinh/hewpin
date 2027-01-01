import { expect, it } from 'vitest';
import { expectFreshSessionWait } from './fresh-session-skill-helpers.js';
import { lines, readSkill } from './helpers.js';
import { itemsOf, sectionOf } from './skill-text.js';

const review = readSkill('review');
const setup = sectionOf(review, 'Setup');
const outcome = sectionOf(review, 'Outcome');
const sharedOffer = /fresh session offer/i;
const enterReview =
  /\/hewpin-review\b|\brun this skill again\b|\bReview runs again\b|\b(?:start|spawn|dispatch|launch|run) (?:the |another |a new )?reviewer\b/i;
const enterBuild =
  /\/hewpin-build\b|\bBuild with those findings\b|\b(?:start|spawn|dispatch|launch|run) (?:the )?implementer\b/i;
const handFixComplete = /(?:user|they)[^.;]*(?:says?|reports?|confirms?)[^.;]*(?:done|complete|finished)/i;
const handFixOutcome = /\bhand[- ]fix\b[^.;]*\bOutcome\b|\bOutcome\b[^.;]*\bhand[- ]fix\b/i;

function expectSharedHandoff(route: string, stage: 'Build' | 'Review', dispatch: RegExp) {
  const beforeDispatch = route.split(dispatch)[0]!;
  expect(beforeDispatch, route).toMatch(sharedOffer);
  expect(beforeDispatch, 'destination of the shared handoff').toMatch(
    new RegExp(`\\b(?:next stage[^.;]*|(?:with|for|before|stage) )${stage}\\b|\\b${stage}\\b[^.;]*next stage`, 'i'),
  );
  expectFreshSessionWait();
}

it('keeps waiting for a hand fix at the limit, then uses the shared Review handoff', () => {
  const [route] = lines(outcome, /await-user "[^"]*hand fix[^"]*"/i);
  const [wait, completed] = route?.split(/end the turn\b/i) ?? [];
  expect(wait).toMatch(/await-user "[^"]*hand fix[^"]*"[^\n]*without `resume`/i);
  expect(completed).toMatch(handFixComplete);
  expectSharedHandoff(completed!.split(handFixComplete)[1]!, 'Review', enterReview);
});

it('on resume, waits for the report of a completed hand fix and uses the Review handoff without asking again', () => {
  const [step] = lines(setup, /waits? for the hand fix/i);
  const resumed = step?.split(/waits? for the hand fix/i)[1];
  expect(resumed).toMatch(handFixComplete);
  expect(resumed).not.toMatch(/await-user|\bask (?:the user|again)\b/i);
  const completed = resumed!.split(handFixComplete)[1]!;
  if (!handFixOutcome.test(completed.split(enterReview)[0]!)) {
    expectSharedHandoff(completed, 'Review', enterReview);
  }
});

it('saves ordinary fixes for undecided findings and applies the cap before the shared Build handoff', () => {
  const route = itemsOf(outcome).find((item) => /^- Only \*\*Undecided\*\*/i.test(item)) ?? '';
  expect(route).toMatch(/save answer[\s\S]*fix\|dismissed[\s\S]*(?:log lines|add finding)[\s\S]*verdict fail/i);
  expect(route.split(sharedOffer)[0]).toMatch(/cap rule|fix-round cap|same cap/i);
  const failed = route.slice(route.indexOf('verdict fail'));
  expectSharedHandoff(failed, 'Build', enterBuild);
});

it('reports hook rewrites and takes the shared handoff before reviewing the same scope again and passing its slices', () => {
  const [route] = lines(sectionOf(review, 'After a pass'), /names files a hook rewrote/i);
  expect(route).toMatch(/tell the user which|(?:show|report|list|name) [^.;]*rewritten files/i);
  expect(route).toMatch(/(?:this|same) scope/i);
  expect(route).toMatch(/(?:before|until)[^.;]*\[passed\]|\[passed\][^.;]*until[^.;]*pass/i);
  expectSharedHandoff(route!, 'Review', enterReview);
});

it('refreshes the reviewer brief after pulled tests and recounts the new scope from the same log rule as Setup', () => {
  const steps = itemsOf(setup);
  const logRule = steps.find((step) => /\bFix round\b/i.test(step) && /hewpin\.mjs" log\b/.test(step));
  expect(logRule).toMatch(/this scope[\s\S]*after the last `- Scope change:`/i);
  const logStep = logRule!.match(/^\s*(\d+)\./)![1];
  const pull = steps.find((step) => /a pulled commit changed those locked tests/i.test(step));
  const returning = pull?.split(/\bOn return\b/i)[1]?.split(enterReview)[0];
  expect(returning).toMatch(/brief reviewer[^.\n]*scope/i);
  const recount = returning!.split('brief reviewer')[1]!;
  const repeatLogStep = `\\bsteps? (?:\\d+(?:, | and | through ))*${logStep}\\b`;
  const countFromLog = /\blog\b[^.]*after (?:the )?last[^.]*scope change/i;
  expect(recount, 'the fix-round count comes from the scoped log, not the brief').toMatch(
    new RegExp(`${repeatLogStep}|${countFromLog.source}`, 'i'),
  );
});
