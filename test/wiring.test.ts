import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { mergeClaudeHooks, removeClaudeHooks, SettingsParseError } from '../src/install/claude-settings.js';
import { upsertCodexBlock, removeCodexBlock, renderCodexHookBlock } from '../src/install/codex-config.js';
import { hookSpecs, hookCommand } from '../src/install/hook-wiring.js';
import { resolveTargets } from '../src/core/targets.js';

const globalT = (home: string) => resolveTargets({ mode: 'global', home } as any);
const cmdFor = (tool: 'claude' | 'codex') => {
  const t = globalT('/tmp/a b/');
  return (s: { script: string }) => hookCommand(tool, t, s.script);
};
const claudeCommand = cmdFor('claude');

describe('claude settings', () => {
  it('merges into empty settings', () => {
    const out = mergeClaudeHooks('', hookSpecs('claude'), claudeCommand);
    const j = JSON.parse(out);
    expect(Object.keys(j.hooks).sort()).toEqual(['PreCompact', 'PreToolUse', 'SessionStart', 'Stop']);
    expect(j.hooks.PreToolUse[0].matcher).toBe('Edit|Write|MultiEdit');
    expect(j.hooks.Stop[0].matcher).toBeUndefined();
    expect(out.endsWith('\n')).toBe(true);
  });
  it('idempotent merge', () => {
    const a = mergeClaudeHooks('', hookSpecs('claude'), claudeCommand);
    expect(mergeClaudeHooks(a, hookSpecs('claude'), claudeCommand)).toBe(a);
  });
  it.each(['echo user-stop', 'node /projects/hewpin/hooks/check.mjs'])(
    'preserves %s on merge and remove',
    (command) => {
      const user = {
        model: 'x',
        hooks: {
          Stop: [{ hooks: [{ type: 'command', command }] }],
          PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo user-pre' }] }],
        },
      };
      const text = JSON.stringify(user, null, 2) + '\n';
      const merged = JSON.parse(mergeClaudeHooks(text, hookSpecs('claude'), claudeCommand));
      expect(merged.hooks.Stop[0]).toEqual(user.hooks.Stop[0]);
      expect(merged.hooks.PreToolUse[0]).toEqual(user.hooks.PreToolUse[0]);
      expect(merged.hooks.Stop).toHaveLength(2);
      const removed = removeClaudeHooks(JSON.stringify(merged), claudeCommand);
      expect(JSON.parse(removed)).toEqual(user);
    },
  );
  it('remove drops empty events and hooks we created', () => {
    const a = mergeClaudeHooks('{"model":"x"}', hookSpecs('claude'), claudeCommand);
    expect(JSON.parse(removeClaudeHooks(a, claudeCommand))).toEqual({ model: 'x' });
  });
  it('keeps one Stop command through repeated updates and removes only that command from mixed groups', () => {
    const stop = { type: 'command', command: claudeCommand({ script: 'stop-gate.mjs' }) };
    const mine = { type: 'command', command: 'echo hi' };
    const first = { description: 'notify', hooks: [mine, { ...stop, timeout: 15 }] };
    const last = { hooks: [{ type: 'command', command: 'echo bye' }] };
    const text = JSON.stringify({
      hooks: { Stop: [first, { hooks: [stop] }, { hooks: [stop, ...last.hooks, stop] }] },
    });
    const merged = mergeClaudeHooks(text, hookSpecs('claude'), claudeCommand);
    expect(JSON.parse(merged).hooks.Stop).toEqual([first, last]);
    expect(mergeClaudeHooks(merged, hookSpecs('claude'), claudeCommand)).toBe(merged);
    for (const settings of [text, merged]) {
      expect(JSON.parse(removeClaudeHooks(settings, claudeCommand))).toEqual({
        hooks: { Stop: [{ ...first, hooks: [mine] }, last] },
      });
    }
  });
  it('does not claim the same command under another event or matcher', () => {
    const ask = { type: 'command', command: claudeCommand({ script: 'plain-questions.mjs' }) };
    const user = {
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [ask] }],
        SessionStart: [{ matcher: 'AskUserQuestion', hooks: [ask] }],
      },
    };
    const merged = mergeClaudeHooks(JSON.stringify(user), hookSpecs('claude'), claudeCommand);
    expect(JSON.parse(merged).hooks.PreToolUse).toContainEqual({ matcher: 'AskUserQuestion', hooks: [ask] });
    expect(JSON.parse(removeClaudeHooks(merged, claudeCommand))).toEqual(user);
  });
  it('throws on invalid JSON without writing', () => {
    const merge = () => mergeClaudeHooks('{nope', hookSpecs('claude'), claudeCommand, '/r/.claude/settings.json');
    expect(merge).toThrow(SettingsParseError);
    expect(merge).toThrow(/\/r\/\.claude\/settings\.json/);
    expect(() => removeClaudeHooks('[1]', claudeCommand)).toThrow(SettingsParseError);
  });
});

describe('codex config', () => {
  const block = () => renderCodexHookBlock(hookSpecs('codex'), cmdFor('codex'));
  it('rendered codex config parses with smol-toml', () => {
    const p: any = parse(block());
    expect(p.hooks.PreToolUse[0].matcher).toBe('^apply_patch$');
    expect(p.hooks.PreToolUse[0].hooks[0].type).toBe('command');
    expect(p.hooks.Stop[0].hooks[0].command).toContain(
      `"${join('/tmp/a b/', '.config', 'hewpin')}/hooks/stop-gate.mjs"`,
    );
    expect(p.hooks.SessionStart[0].matcher).toBe('compact');
  });
  it('parses repo-mode commands with $(...) and quotes', () => {
    const t = { mode: 'repo' } as any;
    const b = renderCodexHookBlock(hookSpecs('codex'), (s) => hookCommand('codex', t, s.script));
    const p: any = parse(b);
    expect(p.hooks.Stop[0].hooks[0].command).toBe(
      'node "./$(git rev-parse --show-cdup).agents/hewpin/hooks/stop-gate.mjs" --tool codex',
    );
  });
  it('falls back to escaped basic string when command has a single quote', () => {
    const b = renderCodexHookBlock([{ event: 'Stop', script: 's.mjs' }], () => `node "/it's/x" \\y`);
    expect((parse(b) as any).hooks.Stop[0].hooks[0].command).toBe(`node "/it's/x" \\y`);
  });
  it('upsert replaces previous block and preserves user comments', () => {
    const user = '# my comment\nmodel = "o3"\r\n\n[features]\n# keep me\n';
    const once = upsertCodexBlock(user, block());
    expect(once.startsWith(user)).toBe(true);
    expect(upsertCodexBlock(once, block())).toBe(once);
    const b2 = block().replace('compact', 'compact2');
    const twice = upsertCodexBlock(once, b2);
    expect(twice.match(/# BEGIN hewpin/g)).toHaveLength(1);
    expect(twice).toContain('compact2');
    expect(twice.startsWith(user)).toBe(true);
    expect(removeCodexBlock(once)).toBe(user);
  });
  it('upsert into empty text and remove back to empty', () => {
    const t = upsertCodexBlock('', block());
    expect(t.startsWith('# BEGIN hewpin')).toBe(true);
    expect(removeCodexBlock(t)).toBe('');
  });
  it('preserves text after the block', () => {
    const text = upsertCodexBlock('a = 1\n', block()) + '\n[x]\nb = 2\n';
    const out = upsertCodexBlock(text, block());
    expect(out).toBe(text);
    expect(removeCodexBlock(text)).toBe('a = 1\n\n[x]\nb = 2\n');
  });
});

describe('hook commands', () => {
  it('quotes hook commands with spaces', () => {
    const c = hookCommand('claude', globalT('/tmp/a b/'), 'stop-gate.mjs');
    expect(c).toContain(`"${join('/tmp/a b/', '.config', 'hewpin')}/hooks/stop-gate.mjs"`);
    expect(c).toMatch(/--tool claude$/);
  });
  it('repo commands', () => {
    const t = { mode: 'repo' } as any;
    expect(hookCommand('claude', t, 'x.mjs')).toBe(
      'node "$CLAUDE_PROJECT_DIR/.agents/hewpin/hooks/x.mjs" --tool claude',
    );
  });
  it('specs', () => {
    expect(hookSpecs('codex').map((s) => s.matcher)).toEqual(['^apply_patch$', undefined, 'compact']);
  });
});
