import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FINAL, claudeTask, claudeTools } from './fake-claude.js';
import { validVerdict } from './fake-codex.js';
import { HEWPIN, runHp } from './helpers.js';

const REPORT = 'returns {"a":1} now\n\n- it\'s $x with `ticks`';
const saveReport = (report: string) => `node "${HEWPIN}" save report <<'HEWPIN_TEXT'\n${report}\nHEWPIN_TEXT`;
const denied = (...commands: string[]) => ({ FAKE_CLAUDE_DENIED: JSON.stringify(commands) });

const finding = {
  location: 'src/widget.ts:7',
  expectation: 'an empty list gives no rows',
  proof: 'it gives one row',
  scenario: 'open the page with no widgets and see a row',
  impact: 'high',
  confidence: 'high',
};
const failing = { ...validVerdict, pass: false, blocking: [finding], approach: { advice: 'patch', why: 'one fix' } };
const verdictOf = (verdict: unknown) => ({ FAKE_CLAUDE_VERDICT: JSON.stringify(verdict) });

function setup() {
  const repo = claudeTask();
  const tools = claudeTools();
  const saved = (kind: 'report' | 'findings') => runHp(repo, ['saved', kind]).stdout;
  return { repo, saved, run: (role: string, env: Record<string, string> = {}) => tools.run(repo, role, env) };
}

describe.skipIf(process.platform === 'win32')('the result of claude-run', () => {
  it.each(['scout', 'tester', 'implementer'])("holds the %s's final text", (role) => {
    const result = setup().run(role);
    expect(Object.values(result)).toContain(FINAL);
    expect(result.error).toBeUndefined();
    expect(result.denied ?? []).toEqual([]);
  });

  it.each(['tester', 'implementer'])('is no error when the %s changed files', (role) => {
    const { repo, run } = setup();
    const result = run(role, { FAKE_CLAUDE_EDIT: 'a.txt' });
    expect(result.error).toBeUndefined();
    expect(Object.values(result)).toContain(FINAL);
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('changed by claude\n');
  });

  it.each(['scout', 'tester', 'implementer', 'reviewer'])('lists every command refused to the %s', (role) => {
    const result = setup().run(role, { ...denied('git push origin x', 'rm -rf build'), ...verdictOf(validVerdict) });
    expect(result.denied).toEqual([
      expect.stringContaining('git push origin x'),
      expect.stringContaining('rm -rf build'),
    ]);
  });

  it('holds the verdict of the reviewer, which is saved as findings', () => {
    const { run, saved } = setup();
    const result = run('reviewer', verdictOf(failing));
    expect(Object.values(result)).toContainEqual(failing);
    expect(saved('findings')).toContain(finding.location);
  });

  it('saves no findings from a reviewer that could not load its starting context', () => {
    const { run, saved } = setup();
    const unloaded = { ...finding, location: `node "${HEWPIN}" context reviewer --pass blind` };
    run('reviewer', verdictOf({ ...failing, blocking: [unloaded] }));
    expect(saved('findings')).toBe('no saved findings\n');
  });
});

describe.skipIf(process.platform === 'win32')('an implementer report under claude-run', () => {
  it('is saved word for word from the last refused save report call', () => {
    const { run, saved } = setup();
    const result = run('implementer', denied(saveReport('first draft'), 'git push', saveReport(REPORT)));
    expect(result.denied).toHaveLength(3);
    expect(saved('report')).toContain(`\n\n${REPORT}\n`);
  });

  it('stays as saved when no save report call was refused', () => {
    const { repo, run, saved } = setup();
    expect(runHp(repo, ['save', 'report'], 'saved by the helper\n').code).toBe(0);
    run('implementer', denied('git push'));
    expect(saved('report')).toContain('saved by the helper');
  });
});
