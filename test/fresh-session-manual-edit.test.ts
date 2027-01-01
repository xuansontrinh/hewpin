import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { expectFreshSessionWait, freshSessionOffer } from './fresh-session-skill-helpers.js';
import { lines, readSkill } from './helpers.js';
import { TOLD_TO_WAIT } from './hooks/answered-question-fixtures.js';
import { expectParts } from './hooks/context-fixtures.js';
import { freshSession, piShellAt } from './hooks/conversation-fixtures.js';
import { copiedTask } from './hooks/copied-task.js';
import { reviewRound } from './hooks/minor-fixes-fixtures.js';
import { trailSession } from './hooks/progress-trail-fixtures.js';
import { hp } from './hooks/session-fixtures.js';
import { itemsOf, sectionOf } from './skill-text.js';

const OFFER = 'fresh session offer';
const review = readSkill('review');
const manualEdit = /(?:code|manual)[^.\n]*(?:edit|change)|(?:edit|change)[^.\n]*after (?:a|the|its) pass/i;
const staleReview =
  /(?:verdict|review|pass)[^.\n]*(?:stale|no longer|invalidat)|(?:stale|invalidat)[^.\n]*(?:verdict|review|pass)/i;
const enterReview =
  /\/hewpin-review\b|\breview (?:runs )?again\b|\b(?:start|spawn|dispatch|launch|run) (?:the |another |a new )?reviewer\b/i;

it('takes the shared Review handoff before starting another reviewer after a manual edit invalidates a pass', () => {
  const route = itemsOf(sectionOf(review, 'After a pass')).find((item) => manualEdit.test(item));
  expect(route).toBeDefined();
  const beforeReview = route!.split(enterReview)[0]!;
  expect(beforeReview, route).toMatch(/fresh session offer/i);
  expect(beforeReview).toMatch(/\bReview\b[^.\n]*next stage|\bnext stage\b[^.\n]*\bReview\b/i);
  expect(freshSessionOffer).toMatch(/when `ask` is false[^.\n]*go on/i);
  expectFreshSessionWait();
  expect(lines(freshSessionOffer, /Continue here.*\bresume\b.*without offering again/i)).not.toEqual([]);
});

it.each([
  { projected: 319_999, ask: false },
  { projected: 320_000, ask: true },
])(
  'on resume after a manual edit, waits: $ask at $projected projected tokens and does not ask twice',
  ({ projected, ask }) => {
    const repo = copiedTask('passing review of the widget', () => {
      const task = trailSession();
      task.hp('stage', 'build');
      writeFileSync(join(task.repo, 'widget.js'), 'export const widget = "reviewed";\n');
      reviewRound(task, 'pass', 1);
      return task.repo;
    });
    writeFileSync(join(repo, 'widget.js'), 'export const widget = "edited after review";\n');
    const env = piShellAt(projected - 20_000, 400_000, 'resumed-review');
    const beforeHandoff = hp(repo, ['context', 'main'], env).stdout.split('\n\n')[0]!;
    if (ask) {
      const sharedRoute = /fresh session offer|After a pass/i;
      const setupRoute = lines(sectionOf(review, 'Setup'), sharedRoute).find(
        (line) => (manualEdit.test(line) || staleReview.test(line)) && sharedRoute.test(line.split(enterReview)[0]!),
      );
      const stalePass = manualEdit.test(beforeHandoff) || staleReview.test(beforeHandoff);
      expect
        .soft(
          sharedRoute.test(beforeHandoff.split(enterReview)[0]!) || (stalePass && setupRoute !== undefined),
          `route to the offer before reviewer dispatch:\n${beforeHandoff}`,
        )
        .toBe(true);
    } else {
      expect(beforeHandoff).not.toContain(TOLD_TO_WAIT);
    }
    expect(freshSession(repo, 'review', env)).toMatchObject({ ask, long: ask, expectedTokensUsed: projected });

    if (ask) {
      hp(repo, ['await-user', OFFER], env);
      expectParts(hp(repo, ['context', 'main'], env).stdout, [OFFER, TOLD_TO_WAIT]);
      hp(repo, ['save', 'answer'], env, 'Continue here');
      expectParts(hp(repo, ['context', 'main'], env).stdout, ['saved answer', 'Continue here'], [TOLD_TO_WAIT]);
      hp(repo, ['resume'], env);
    }
    expectParts(hp(repo, ['context', 'main'], env).stdout, ['/hewpin-review'], [OFFER, TOLD_TO_WAIT]);
  },
);
