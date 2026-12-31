import { REPO_HOME, type Targets } from '../core/targets.js';

export interface HookSpec {
  event: string;
  matcher?: string;
  script: string;
}

export type HookTool = 'claude' | 'codex';

export function hookSpecs(tool: HookTool): HookSpec[] {
  return [
    {
      event: 'PreToolUse',
      matcher: tool === 'claude' ? 'Edit|Write|MultiEdit' : '^apply_patch$',
      script: 'guard-locked-tests.mjs',
    },
    { event: 'Stop', script: 'stop-gate.mjs' },
    { event: 'SessionStart', matcher: 'compact', script: 'reinject-context.mjs' },
    // https://code.claude.com/docs/en/hooks.md (PreCompact): no matcher runs it for manual and automatic compaction
    ...(tool === 'claude'
      ? [
          { event: 'PreCompact', script: 'precompact-instructions.mjs' },
          { event: 'PreToolUse', matcher: 'AskUserQuestion', script: 'plain-questions.mjs' },
        ]
      : []),
  ];
}

export function hookCommand(tool: HookTool, targets: Targets, script: string): string {
  if (targets.mode === 'global') {
    return `node "${targets.hewpinHome}/hooks/${script}" --tool ${tool}`;
  }
  // `--show-cdup` never names the checkout folder, whose trailing line breaks `$(…)` would drop.
  const base = tool === 'claude' ? '$CLAUDE_PROJECT_DIR/' : './$(git rev-parse --show-cdup)';
  return `node "${base}${REPO_HOME}/hooks/${script}" --tool ${tool}`;
}
