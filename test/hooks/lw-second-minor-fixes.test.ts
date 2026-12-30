import { describe, expect, it } from 'vitest';
import { nextStep } from './context-fixtures.js';
import { taskText } from './lw-write-helpers.js';
import {
  NONE_PICKED,
  ONE_PICKED,
  addFixItem,
  nothingToBuild,
  reviewRound,
  secondPick,
} from './minor-fixes-fixtures.js';
import { nowOf, trailOf } from './progress-trail-fixtures.js';

const DONE = 'Run /hewpin-done.';

describe.each([
  ['a task without slices', false],
  ['a large task', true],
])('a second round of picked minor findings on %s', (_name, large) => {
  it.each([
    ['a picked finding', ONE_PICKED],
    ['none', NONE_PICKED],
  ])('makes the picked findings the next step after a first answer with %s', (_how, first) => {
    const { repo } = secondPick(large, first);
    expect(nextStep(repo)).toMatch(/\/hewpin-review\b/);
    expect(nextStep(repo)).toMatch(/picked/i);
    expect(nextStep(repo)).not.toContain('hewpin-done');
  });

  it('puts its work items under the Minor fixes line', () => {
    const s = secondPick(large);
    addFixItem(s, 'second-fix-item [src/widget.ts]');
    expect(taskText(s.repo)).toMatch(/^- ⬜ Minor fixes\n(?: {2}.*\n)*? {2}- W\d+ .*second-fix-item/m);
  });

  it('adds Build and Review to the minor fixes line and goes on to Done after the pass', () => {
    const s = secondPick(large);
    const earlier = s.before.slice(0, -1);
    const fixes = s.before.at(-1)!;
    expect(fixes).toContain('**minor fixes:**');
    addFixItem(s, 'second-fix-item [src/widget.ts]');

    const building = s.lw('stage', 'build');
    expect(trailOf(building)).toEqual([...earlier, `${fixes} → Build ▶️`]);
    expect(nowOf(building)).toContain('**Now: Build, minor fixes**');
    expect(trailOf(s.lw('stage', 'review'))).toEqual([...earlier, `${fixes} → Build ✅ → Review ▶️`]);
    expect(trailOf(reviewRound(s, 'pass', 3, s.scope))).toEqual([...earlier, `${fixes} → Build ✅ → Review ✅`]);
    expect(nextStep(s.repo)).toBe(DONE);
  });

  it('has nothing to build once Test fixed them all inside locked tests', () => {
    const s = secondPick(large);
    const earlier = s.before.slice(0, -1);
    const fixes = s.before.at(-1)!;

    const testing = s.lw('reopen', 'test', 'the picked finding sits in a locked test');
    expect(trailOf(testing)).toEqual([...earlier, `${fixes} → ↩️ Test ▶️`]);
    const building = s.lw('stage', 'build');
    expect(trailOf(building)).toEqual([...earlier, `${fixes} → ↩️ Test ✅ → Build ▶️`]);
    expect(nothingToBuild(s, 'implementer')).toBe(true);
    reviewRound(s, 'pass', 3, s.scope);
    expect(nextStep(s.repo)).toBe(DONE);
  });
});
