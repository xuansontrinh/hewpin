import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isolatedEnv, makeRepo, runLw } from './helpers.js';

const HOOK = resolve(__dirname, '../../content/hooks/precompact-instructions.mjs');
const TASK = 'tasks/t.md';
const RULES = resolve(__dirname, '../../content/prompts/user-messages.md');

export const KEPT_AT_COMPACTION = [
  '- the task file path and the stage;',
  '- any question the user has not answered yet, with its options;',
  '- unresolved review findings, verbatim;',
  '- blocked checks not yet run on the host, with their commands;',
  "- the last review round's findings sent to Build, its approach advice and reason, and its undecided findings not yet asked, word for word until the next verdict;",
  '- any user decision that is not yet written in the task file;',
  `- that every message to the user follows ${RULES}, which is read again after compaction.`,
];

export function activeTask(stage: string): string {
  const repo = makeRepo();
  writeFileSync(join(repo, '.hewpin', TASK), '# T\n\nstatus: active\nstage: plan\n\n## Goal\n\nShip it.\n');
  runLw(repo, ['start', TASK]);
  runLw(repo, ['stage', 'test']);
  if (stage !== 'test') runLw(repo, ['stage', stage]);
  return repo;
}

export function precompact(cwd: string, input?: string, env?: Record<string, string>) {
  const r = spawnSync('node', [HOOK, '--tool', 'claude'], {
    cwd,
    input: input ?? JSON.stringify({ hook_event_name: 'PreCompact', trigger: 'auto', cwd }),
    encoding: 'utf8',
    env: isolatedEnv(env),
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}
