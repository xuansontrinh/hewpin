import { mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { copiedTask } from './copied-task.js';
import { blockReason, git, loadFixture, makeRepo, runHook as run, runLw } from './helpers.js';

const FIX = resolve(__dirname, '../fixtures/hooks');
const TASK = 'tasks/2026-11-08-x.md';
const TOOLS = ['claude', 'codex'] as const;

function payload(tool: string, kind: string, repo: string, edit?: (p: any) => void): string {
  const p = loadFixture(join(FIX, `${tool}-${kind}.json`), repo);
  edit?.(p);
  return JSON.stringify(p);
}

const setup = (stage: string, locked = true): string =>
  copiedTask(`setup ${stage} ${locked}`, () => {
    const repo = makeRepo();
    writeFileSync(
      join(repo, '.hewpin/tasks/2026-11-08-x.md'),
      '# Title\n\n## Goal\n\nShip the widget.\n\n## Decisions\n\n- D1: use sqlite\n- D2: no cache\n\nOther line.\n',
    );
    runLw(repo, ['start', TASK]);
    runLw(repo, ['stage', 'test']);
    if (locked) {
      mkdirSync(join(repo, 'test'));
      writeFileSync(join(repo, 'test/t.test.ts'), 'x');
      expect(runLw(repo, ['lock', 'test/t.test.ts']).code).toBe(0);
    }
    if (stage !== 'test') runLw(repo, ['stage', stage]);
    return repo;
  });

describe.each(TOOLS)('guard-locked-tests (%s)', (tool) => {
  it('guard denies edit of locked test during build', () => {
    const repo = setup('build');
    const r = run('guard-locked-tests.mjs', tool, payload(tool, 'pretooluse', repo), repo);
    expect(blockReason(r)).toContain(
      'hewpin: test/t.test.ts is a locked acceptance test. Ask the user before changing it.',
    );
  });

  it('guard allows edit of locked test outside build', () => {
    const repo = setup('review');
    const r = run('guard-locked-tests.mjs', tool, payload(tool, 'pretooluse', repo), repo);
    expect(r.code).toBe(0);
    expect(blockReason(r)).toBeNull();
  });

  it('guard allows non-locked path', () => {
    const repo = setup('build');
    const input = payload(tool, 'pretooluse', repo, (p) => {
      if (tool === 'claude') p.tool_input.file_path = join(repo, 'src/other.ts');
      else p.tool_input.command = p.tool_input.command.replace('test/t.test.ts', 'src/other.ts');
    });
    expect(blockReason(run('guard-locked-tests.mjs', tool, input, repo))).toBeNull();
  });
});

it('guard (codex) denies Delete File, Move to and a later file of the patch on a locked path', () => {
  const repo = setup('build');
  for (const line of [
    '*** Delete File: test/t.test.ts',
    '*** Update File: x.ts\n*** Move to: test/t.test.ts',
    '*** Add File: src/new.ts\n+a\n*** Update File: test/t.test.ts\n@@\n-x\n+y',
  ]) {
    const input = payload('codex', 'pretooluse', repo, (p) => {
      p.tool_input.command = `*** Begin Patch\n${line}\n*** End Patch\n`;
    });
    expect(run('guard-locked-tests.mjs', 'codex', input, repo).code).toBe(2);
  }
});

describe.each(TOOLS)('stop-gate (%s)', (tool) => {
  it('stop-gate blocks without verdict and allows after pass verdict', () => {
    const repo = setup('build');
    const input = payload(tool, 'stop', repo);
    const r = run('stop-gate.mjs', tool, input, repo);
    expect(blockReason(r)).toContain(
      'hewpin: no passing review for the current code. Run /hewpin-review (or finish the fix loop) before stopping.',
    );
    const s = JSON.parse(runLw(repo, ['status', '--history']).stdout);
    expect(s.stopBlocks).toBe(1);
    expect(s.history.at(-1)).toMatchObject({ event: 'stop-blocked', detail: '1' });
    runLw(repo, ['verdict', 'pass', '--round', '1']);
    expect(blockReason(run('stop-gate.mjs', tool, input, repo))).toBeNull();
  });

  it('stop-gate blocks when code changed after pass', () => {
    const repo = setup('review');
    runLw(repo, ['verdict', 'pass', '--round', '1']);
    writeFileSync(join(repo, 'a.txt'), 'changed\n');
    expect(blockReason(run('stop-gate.mjs', tool, payload(tool, 'stop', repo), repo))).not.toBeNull();
  });

  it('stop-gate allows after 3 blocks with warning', () => {
    const repo = setup('build');
    const input = payload(tool, 'stop', repo);
    for (let i = 0; i < 3; i++) expect(blockReason(run('stop-gate.mjs', tool, input, repo))).not.toBeNull();
    const r = run('stop-gate.mjs', tool, input, repo);
    expect(blockReason(r)).toBeNull();
    expect(r.stderr).toContain('hewpin: stop-gate limit reached; review gate NOT satisfied.');
  });

  it('stop-gate fails open on corrupt state', () => {
    const repo = setup('build');
    const dir = join(repo, '.hewpin/state');
    const f = JSON.parse(runLw(repo, ['status']).stdout) && readdirSync(dir)[0];
    writeFileSync(join(dir, f), '{not json');
    expect(blockReason(run('stop-gate.mjs', tool, payload(tool, 'stop', repo), repo))).toBeNull();
  });

  it('stop-gate allows silently while awaiting the user, and blocks again after resume', () => {
    const repo = setup('review');
    runLw(repo, ['await-user', 'undecided U1']);
    const input = payload(tool, 'stop', repo);
    const r = run('stop-gate.mjs', tool, input, repo);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('');
    expect(JSON.parse(runLw(repo, ['status']).stdout).stopBlocks).toBe(0);
    runLw(repo, ['resume']);
    expect(blockReason(run('stop-gate.mjs', tool, input, repo))).not.toBeNull();
  });

  // Shape captured from a real Claude Code 2.1.319 Stop payload while a backgrounded subagent ran.
  const running = [
    {
      id: 'ae00e15d80a27bba1',
      type: 'subagent',
      status: 'running',
      description: 'Blind review of slice S1',
      agent_type: 'hewpin-reviewer',
    },
  ];

  it('stop-gate allows silently while a background task is running, and blocks again once none is', () => {
    const repo = setup('review');
    const r = run(
      'stop-gate.mjs',
      tool,
      payload(tool, 'stop', repo, (p) => {
        p.background_tasks = running;
      }),
      repo,
    );
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('');
    expect(JSON.parse(runLw(repo, ['status']).stdout).stopBlocks).toBe(0);
    expect(
      blockReason(
        run(
          'stop-gate.mjs',
          tool,
          payload(tool, 'stop', repo, (p) => {
            p.background_tasks = [];
          }),
          repo,
        ),
      ),
    ).not.toBeNull();
  });

  it('stop-gate ignores background tasks that are no longer running', () => {
    const repo = setup('build');
    const done = [{ ...running[0], status: 'completed' }];
    expect(
      blockReason(
        run(
          'stop-gate.mjs',
          tool,
          payload(tool, 'stop', repo, (p) => {
            p.background_tasks = done;
          }),
          repo,
        ),
      ),
    ).not.toBeNull();
  });

  it('stop-gate allows in plan stage', () => {
    const repo = setup('test', false);
    expect(blockReason(run('stop-gate.mjs', tool, payload(tool, 'stop', repo), repo))).toBeNull();
  });
});

describe.each(TOOLS)('reinject-context (%s)', (tool) => {
  it('reinject prints goal, stage and decisions', () => {
    const repo = setup('build');
    const r = run('reinject-context.mjs', tool, payload(tool, 'compact', repo), repo);
    expect(r.code).toBe(0);
    const text = tool === 'codex' ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : r.stdout;
    if (tool === 'codex') expect(JSON.parse(r.stdout).hookSpecificOutput.hookEventName).toBe('SessionStart');
    expect(text).toContain(`hewpin: active task ${TASK}`);
    expect(text).toContain('Ship the widget.');
    expect(text).toContain('Stage: build');
    expect(text).toContain('- D1: use sqlite');
    expect(text).toContain('- D2: no cache');
    expect(text).toContain('Continue /hewpin-build; locked tests must not be edited.');
    expect(text).not.toContain('Other line.');
    expect(text.trim().split('\n').length).toBeLessThanOrEqual(40);
  });

  it('reinject tells the agent it is waiting on the user', () => {
    const repo = setup('build');
    runLw(repo, ['await-user', 'deviation D3']);
    const r = run('reinject-context.mjs', tool, payload(tool, 'compact', repo), repo);
    expect(r.code).toBe(0);
    const text = tool === 'codex' ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : r.stdout;
    expect(text).toContain(
      'Waiting on the user: deviation D3 — do not proceed until they answer; then run hewpin.mjs resume.',
    );
    expect(text).toContain('Stage: build');
  });

  it('reinject without task file prints header, stage, next step', () => {
    const repo = setup('plan', false);
    const r = run('reinject-context.mjs', tool, payload(tool, 'compact', repo), repo);
    expect(r.stdout).toContain('Stage: plan');
  });
});

describe('no-op and timing', () => {
  const cases: [string, string][] = [
    ['guard-locked-tests.mjs', 'pretooluse'],
    ['stop-gate.mjs', 'stop'],
    ['reinject-context.mjs', 'compact'],
  ];
  it.each(cases)('hooks no-op without active task (%s)', (script, kind) => {
    const repo = makeRepo();
    const r = run(script, 'claude', payload('claude', kind, repo), repo);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('');
  });

  it.each(cases)('hooks no-op outside git and without .hewpin (%s)', (script, kind) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'lw-nogit-')));
    const r = run(script, 'claude', payload('claude', kind, dir), dir);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('');
  });

  // Windows process spawn plus git is slower.
  const budgetMs = process.platform === 'win32' ? 3000 : 1000;
  it.each(cases)(`each hook exits within ${budgetMs} ms (%s)`, (script, kind) => {
    const repo = setup('build');
    git(repo, ['status']);
    const t0 = Date.now();
    run(script, 'claude', payload('claude', kind, repo), repo);
    expect(Date.now() - t0).toBeLessThan(budgetMs);
  });
});

describe('symlink handling', () => {
  it('guard denies edit through a symlinked directory inside the repo', () => {
    const repo = setup('build');
    symlinkSync(join(repo, 'test'), join(repo, 'tlink'));
    const input = payload('claude', 'pretooluse', repo, (p) => {
      p.tool_input.file_path = join(repo, 'tlink/t.test.ts');
    });
    expect(blockReason(run('guard-locked-tests.mjs', 'claude', input, repo))).not.toBeNull();
  });

  it('guard denies when payload cwd is a symlink to the repo (logical absolute path)', () => {
    const repo = setup('build');
    const link = join(realpathSync(mkdtempSync(join(tmpdir(), 'lw-ln-'))), 'logical');
    symlinkSync(repo, link);
    for (const tool of TOOLS) {
      const input = JSON.stringify(JSON.parse(payload(tool, 'pretooluse', link)));
      const r = run('guard-locked-tests.mjs', tool, input, repo);
      expect(blockReason(r)).toContain('hewpin: test/t.test.ts is a locked');
    }
  });

  it('guard resolves a Write to a not-yet-existing path under a symlinked dir', () => {
    const repo = setup('build');
    symlinkSync(join(repo, 'test'), join(repo, 'tlink'));
    const input = payload('claude', 'pretooluse', repo, (p) => {
      p.tool_input.file_path = join(repo, 'tlink/new/deep/file.ts');
    });
    const r = run('guard-locked-tests.mjs', 'claude', input, repo);
    expect(r.code).toBe(0);
    expect(r.stderr).toBe('');
  });
});

describe.each(TOOLS)('HEWPIN_HOOKS=off (%s)', (tool) => {
  const OFF = { HEWPIN_HOOKS: 'off' };
  it('every hook exits 0 silently, even where it would block', () => {
    const repo = setup('build');
    const before = runLw(repo, ['status', '--history']).stdout;
    for (const [script, kind] of [
      ['stop-gate.mjs', 'stop'],
      ['guard-locked-tests.mjs', 'pretooluse'],
      ['reinject-context.mjs', 'compact'],
    ] as const) {
      const r = run(script, tool, payload(tool, kind, repo), repo, OFF);
      expect(r.code, script).toBe(0);
      expect(r.stdout, script).toBe('');
      expect(r.stderr, script).toBe('');
    }
    expect(runLw(repo, ['status', '--history']).stdout).toBe(before);
    // Sanity: without the env var the stop gate blocks.
    expect(blockReason(run('stop-gate.mjs', tool, payload(tool, 'stop', repo), repo))).not.toBeNull();
  });

  it('hewpin.mjs itself still works with HEWPIN_HOOKS=off (the reviewer runs check-locks)', () => {
    const repo = setup('build');
    const r = runLw(repo, ['check-locks'], undefined, OFF);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout).ok).toBe(true);
  });
});
