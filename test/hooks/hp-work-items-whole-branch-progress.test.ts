import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runHp } from './helpers.js';
import { nowLine, progressOf } from './task-file-fixtures.js';
import { slicedTask } from './work-items-fixtures.js';

describe('Now line in a whole-branch Build', () => {
  it('counts only the Whole branch work items and follows a mark', () => {
    const { repo, file } = slicedTask([
      ['- S1 ✅ [passed] first — AC1', '- W1 ✅ a', '- W2 ✅ b'],
      ['- S2 ✅ [passed] second — AC1', '- W3 ✅ c'],
    ]);
    const hp = (args: string[], input?: string) => {
      const r = runHp(repo, args, input);
      expect(r.code, r.stderr).toBe(0);
      return nowLine(progressOf(readFileSync(file, 'utf8')));
    };
    hp(['stage', 'review']);
    hp(['verdict', 'fail', '--round', '1']);
    hp(['add', 'round', '--scope', 'whole'], 'fail — 1 blocking\n');
    hp(['add', 'work-item', '--slice', 'whole'], 'fix it\n');
    expect(hp(['stage', 'build'])).toContain(
      '**Now: Build, whole branch** · fix round 1 of 3 · 0 of 1 work items done',
    );
    expect(hp(['mark', 'W4', 'done'])).toContain('1 of 1 work items done');
  });
});
