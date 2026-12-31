import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { readRepoFile } from '../helpers.js';
import { TASK, catalog, codexEnv, doctor, okChecks, startedRepo } from './fake-codex.js';
import { runHp } from './helpers.js';

export const ROLES = ['scout', 'tester', 'implementer', 'reviewer'] as const;
const CODEX_MODELS = catalog('gpt-6.2-astra', 'gpt-6.3-astra', 'gpt-6.2-sol');

// Printed by the real `pi --list-models` 1.11.0 with keys for four providers; only the openrouter rows are cut, to the
// families used here and names close to them.
// https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/cli.md (--list-models)
export const PI_LISTED = readRepoFile('test/fixtures/pi/list-models-1.11.0.txt');

export function fakePi(bin: string, list: string, exit = 0): void {
  const pi = join(bin, 'pi');
  writeFileSync(
    pi,
    `#!/usr/bin/env node
if (!process.argv.includes('--list-models')) process.exit(1);
process.exitCode = ${exit};
process.stdout.write(${JSON.stringify(list)});
`,
  );
  chmodSync(pi, 0o755);
}

/** The env of a command that finds a ready codex and a pi stand-in; `provider` is the pi session's main provider. */
export function toolsEnv({ codex = true, models = CODEX_MODELS, checks = okChecks, provider = 'openai' } = {}) {
  const { PATH, calls } = codexEnv(codex);
  fakePi(PATH, PI_LISTED);
  return { env: { PATH, FAKE_DOCTOR_OUT: doctor(checks), FAKE_MODELS_OUT: models, PI_PROVIDER: provider }, calls };
}

/** Replaces the task header's `<role> model:` lines with those of `lines`, by role. */
export function nameModels(repo: string, lines: Record<string, string>): void {
  const file = join(repo, '.hewpin', TASK);
  const added = Object.entries(lines)
    .map(([role, model]) => `${role} model: ${model}\n`)
    .join('');
  const text = readFileSync(file, 'utf8').replace(/^\w+ model: .*\n/gm, '');
  writeFileSync(file, text.replace('\n\n## Goal', `\n${added}\n## Goal`));
}

type TaskOptions = Parameters<typeof startedRepo>[0] & { models?: Record<string, Record<string, string>> };

/** A started task that names the models of `lines`; `models` replaces entries of the config's `models`. */
export function taskNaming(lines: Record<string, string> = {}, { models, ...opts }: TaskOptions = {}): string {
  const repo = startedRepo(opts);
  nameModels(repo, lines);
  if (models) {
    const file = join(repo, '.hewpin/config.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...config, models: { ...config.models, ...models } }));
  }
  return repo;
}

/** The JSON that `hewpin.mjs <args>` prints. */
export function printed(repo: string, args: string[], env: Record<string, string>, input?: string): any {
  const r = runHp(repo, args, input, env);
  expect(r.code, r.stderr).toBe(0);
  expect(r.stdout, r.stderr).toMatch(/^\s*\{/);
  return JSON.parse(r.stdout);
}

/** An answer for a named model that cannot run: it says why and names no program and no model. */
export function expectProblem(answer: any, from: 'task' | 'name', why = /\S/): void {
  expect(answer).toMatchObject({ from, problem: expect.stringMatching(why) });
  expect(answer.cli).toBeUndefined();
  expect(answer.model).toBeUndefined();
}
