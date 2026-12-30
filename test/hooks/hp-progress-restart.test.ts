import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runHp } from './helpers.js';
import { largeSession, nowOf, sliceLine } from './progress-trail-fixtures.js';
import { TASK, progressOf } from './task-file-fixtures.js';

describe('progress block across a forced restart', () => {
  it('keeps every earlier step when the active task is restarted', () => {
    const { repo, file, hp } = largeSession();
    hp('stage', 'test');
    hp('mark', 'S1', 'tested');
    hp('stage', 'build');
    hp('stage', 'review');
    hp('verdict', 'pass', '--round', '1');
    hp('mark', 'S1', 'passed');
    hp('stage', 'test');
    hp('mark', 'S2', 'tested');
    hp('stage', 'build');
    const r = runHp(repo, ['start', TASK, '--force', '--base', 'HEAD']);
    expect(r.code, r.stderr).toBe(0);
    hp('stage', 'build');
    const lines = progressOf(readFileSync(file, 'utf8'));
    expect(sliceLine(lines, 'slice 1')).toContain('Review ✅');
    expect(sliceLine(lines, 'slice 2')).toContain('Test ✅');
  });

  it('says a slice passed with no fix rounds when its first review passed', () => {
    const { hp } = largeSession();
    hp('stage', 'test');
    hp('mark', 'S1', 'tested');
    hp('stage', 'build');
    hp('stage', 'review');
    hp('verdict', 'pass', '--round', '1');
    hp('mark', 'S1', 'passed');
    const now = nowOf(hp('stage', 'test'));
    expect(now).toContain('slice 1 passed with no fix rounds');
    expect(now).not.toContain('after 0');
  });
});
