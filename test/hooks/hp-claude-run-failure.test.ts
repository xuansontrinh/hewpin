import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FINAL, claudeTask, claudeTools, writeAgents } from './fake-claude.js';
import { validVerdict } from './fake-codex.js';
import { HEWPIN, runHp } from './helpers.js';

const VERDICT = { FAKE_CLAUDE_VERDICT: JSON.stringify(validVerdict) };
// A refused save report would be saved by a run that worked, so a failed one shows that it saves nothing.
const REFUSED_REPORT = {
  FAKE_CLAUDE_DENIED: JSON.stringify([`node "${HEWPIN}" save report <<'HEWPIN_TEXT'\ndone\nHEWPIN_TEXT`]),
};

function failed(
  role: 'implementer' | 'reviewer',
  env: Record<string, string>,
  { installed = true, agents = true } = {},
) {
  const repo = claudeTask({ agents });
  const tools = claudeTools(installed);
  const result = tools.run(repo, role, { ...(role === 'reviewer' ? VERDICT : REFUSED_REPORT), ...env });
  expect(Object.keys(result)).toContain('error');
  expect(Object.values(result)).not.toContain(FINAL);
  expect(result.verdict).toBeUndefined();
  for (const kind of ['report', 'findings']) {
    expect(runHp(repo, ['saved', kind]).stdout).toBe(`no saved ${kind}\n`);
  }
  return { error: result.error as string, calls: tools.calls() };
}

const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe.skipIf(process.platform === 'win32')('claude-run returns an error that names the reason', () => {
  it.each(['implementer', 'reviewer'] as const)('for the %s when claude is missing', (role) => {
    const { error } = failed(role, {}, { installed: false });
    expect(error).toMatch(/claude.*(not found|not installed|missing|PATH)/i);
  });

  it('when claude is signed out, without starting a run', () => {
    const { error, calls } = failed('implementer', { FAKE_CLAUDE_SIGNED_OUT: '1' });
    expect(error).toMatch(/(signed|logged)[ -]?(out|in)|not (sign|logg)/i);
    expect(calls).toEqual([]);
  });

  it.each(['implementer', 'reviewer'] as const)('when the hewpin-%s agent file is missing', (role) => {
    expect(failed(role, {}, { agents: false }).error).toContain(`hewpin-${role}`);
  });

  it('when the run exits with an error, with what claude wrote to stderr', () => {
    const env = { FAKE_CLAUDE_EXIT: '2', FAKE_CLAUDE_STDERR: 'the disk is full\n' };
    expect(failed('implementer', env).error).toContain('the disk is full');
  });

  // Printed by the real claude 2.1.358 with exit code 1 when the API refuses the request.
  it("when the run exits with an error, with the message of claude's result", () => {
    const out = JSON.stringify({
      type: 'result',
      subtype: 'success',
      is_error: true,
      api_error_status: 400,
      terminal_reason: 'api_error',
      result: 'API Error: 400 scripted failure',
      permission_denials: [],
    });
    const env = { FAKE_CLAUDE_EXIT: '1', FAKE_CLAUDE_STDOUT: out };
    expect(failed('implementer', env).error).toContain('API Error: 400 scripted failure');
  });

  it('when the run passes its time limit, and stops its processes', { timeout: 30_000 }, async () => {
    const pidFile = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'hp-pid-'))), 'pids');
    const env = { FAKE_CLAUDE_PID_FILE: pidFile, HEWPIN_CLAUDE_TIMEOUT_MS: '3000' };
    expect(failed('implementer', env).error).toMatch(/timeout|timed out|time limit/i);
    const pids = readFileSync(pidFile, 'utf8').split(' ').map(Number);
    expect(pids).toHaveLength(2);
    await expect.poll(() => pids.filter(running)).toEqual([]);
  });

  it.each<['implementer' | 'reviewer', string, string]>([
    ['implementer', 'nothing', ''],
    ['implementer', 'plain text', 'All done.\n'],
    ['implementer', 'JSON without a result', '{"type":"result"}'],
    ['reviewer', 'a result without a verdict', '{"type":"result","is_error":false,"result":"looks fine"}'],
    [
      'reviewer',
      'a verdict that does not fit its schema',
      '{"type":"result","is_error":false,"result":"x","structured_output":{"pass":"yes"}}',
    ],
  ])('when the %s run prints %s', (role, _what, out) => {
    expect(failed(role, { FAKE_CLAUDE_STDOUT: out }).error).toMatch(/result|verdict|JSON/i);
  });

  it.each(['a.txt', 'new-file.txt'])('when the reviewer changed %s', (file) => {
    expect(failed('reviewer', { FAKE_CLAUDE_EDIT: file }).error).toContain(file);
  });
});

describe.skipIf(process.platform === 'win32')('claude-run with a global install', () => {
  it('finds the Hewpin agent file in the home folder', () => {
    const repo = claudeTask({ agents: false });
    const tools = claudeTools();
    writeAgents(tools.env['CLAUDE_CONFIG_DIR']!);
    const result = tools.run(repo, 'implementer');
    expect(result.error).toBeUndefined();
    expect(Object.values(result)).toContain(FINAL);
  });
});
