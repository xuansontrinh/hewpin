import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blockReason, loadFixture, runHook } from './helpers.js';
import { instructions, repoWith } from './instructions-helpers.js';
import { buildTask } from './stop-gate-helpers.js';

const FIX = resolve(__dirname, '../fixtures/hooks');

describe('hewpin.mjs instructions in a repository with .junie guideline files', () => {
  const LINKS = 'See [more](/docs/more.md) and [gone](/docs/gone.md).\n';

  it.each([
    ['its own AGENTS.md', 'AGENTS.md', ['.junie/AGENTS.md']],
    ['a playbook and a rule', 'AGENTS.md', ['.junie/playbook.md', '.junie/rules/api.md']],
    ['the older guidelines file', 'CLAUDE.md', ['.junie/guidelines.md']],
    ['the older guidelines folder', 'CLAUDE.md', ['.junie/guidelines/api.md']],
  ])('reports the same as without %s, and no junie entry', (_name, shared, guidelines) => {
    const files = { [shared]: 'x\n', 'docs/more.md': 'x\n' };
    const report = instructions(repoWith({ ...files, ...Object.fromEntries(guidelines.map((path) => [path, LINKS])) }));
    expect(Object.keys(report.tools).sort()).toEqual(['claude', 'codex', 'pi']);
    expect(report).toEqual(instructions(repoWith(files)));
  });
});

describe.each(['claude', 'codex'])('hooks with --tool %s', (tool) => {
  it.each(['guard-locked-tests.mjs', 'stop-gate.mjs', 'reinject-context.mjs'])(
    '%s exits 0 with nothing on stdout when stdin is not JSON',
    (script) => {
      const r = runHook(script, tool, '{not json', buildTask());
      expect(r.code, r.stderr).toBe(0);
      expect(r.stdout).toBe('');
    },
  );

  /** Runs `script` in a folder outside the repository, on a payload whose cwd names the repository. */
  function fromElsewhere(script: string, kind: string, toolInput: Record<string, string> = {}) {
    const payload = loadFixture(join(FIX, `${tool}-${kind}.json`), buildTask());
    Object.assign(payload.tool_input ?? {}, toolInput);
    return runHook(script, tool, JSON.stringify(payload), mkdtempSync(join(tmpdir(), 'hp-elsewhere-')));
  }

  it('the locked-test guard finds the repository from cwd in the payload', () => {
    // A relative path, which names the locked test only from the payload's cwd; a Codex patch is relative already.
    const edit: Record<string, string> = tool === 'claude' ? { file_path: 'test/t.test.ts' } : {};
    const r = fromElsewhere('guard-locked-tests.mjs', 'pretooluse', edit);
    expect(blockReason(r)).toContain('test/t.test.ts is a locked acceptance test');
  });

  it('the stop gate finds the repository from cwd in the payload', () => {
    expect(blockReason(fromElsewhere('stop-gate.mjs', 'stop'))).toContain('no passing review');
  });

  it('the context restore finds the repository from cwd in the payload', () => {
    const r = fromElsewhere('reinject-context.mjs', 'compact');
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout).toContain('Stage: build');
  });
});
