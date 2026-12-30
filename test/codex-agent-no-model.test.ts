import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config.js';
import { sha256 } from '../src/core/manifest.js';
import { createTempGitRepo, readJson, runCli } from './helpers.js';
import { catalog, codexEnv, readCalls } from './hooks/fake-codex.js';

const ROLES = ['scout', 'tester', 'implementer', 'reviewer'] as const;
const agentPath = (root: string, role: string) => join(root, `.codex/agents/hewpin-${role}.toml`);

/** A repo and a CLI runner whose codex lists astra; `codex` names the `models.codex` entry of every role. */
function project(codex?: string) {
  const repo = createTempGitRepo('lw-no-model-');
  const { PATH, calls } = codexEnv(true);
  const home = mkdtempSync(join(tmpdir(), 'lw-home-'));
  const run = (args: string[], input?: string) => {
    const r = runCli(repo, args, { home, input, env: { PATH, FAKE_MODELS_OUT: catalog('gpt-6.3-astra') } });
    expect(r.exitCode, r.stderr).toBe(0);
  };
  const configure = () => {
    const models = { ...DEFAULT_CONFIG.models, codex: Object.fromEntries(ROLES.map((role) => [role, codex])) };
    writeFileSync(join(repo, '.hewpin/config.json'), JSON.stringify({ ...DEFAULT_CONFIG, models }));
  };
  const modelCalls = () => readCalls(calls).filter((c) => c.argv[0] === 'debug');
  return { repo, home, run, configure, modelCalls };
}

function expectNoModelLines(root: string) {
  for (const role of ROLES) {
    const agent = parse(readFileSync(agentPath(root, role), 'utf8'));
    expect(agent['name']).toBe(`hewpin-${role}`);
    expect(agent, role).not.toHaveProperty('model');
    expect(agent, role).not.toHaveProperty('model_reasoning_effort');
  }
}

describe.skipIf(process.platform === 'win32')('installed Codex agent files', () => {
  it.each(['astra', 'gpt-6.2-astra', 'inherit'])(
    'name no model and no effort after init and update with models.codex %s',
    (codex) => {
      const { repo, run, configure, modelCalls } = project(codex);
      run(['init', '--profile', 'deep']);
      configure();
      run(['update', '--profile', 'lean']);
      expectNoModelLines(repo);
      expect(modelCalls()).toEqual([]);
    },
  );

  it('name no model and no effort after a global init, which asks codex for no model list', () => {
    const { home, run, modelCalls } = project();
    run(['init', '--global', '--profile', 'thorough'], 'y\n');
    expectNoModelLines(home);
    expect(modelCalls()).toEqual([]);
  });

  it('lose the model and effort lines of an older install at update', () => {
    const { repo, run } = project();
    run(['init']);
    const manifestPath = join(repo, '.hewpin/manifest.json');
    const manifest = readJson(manifestPath);
    for (const role of ROLES) {
      const file = agentPath(repo, role);
      const older = `model = "gpt-6.3-astra"\nmodel_reasoning_effort = "high"\n${readFileSync(file, 'utf8').replace(/^model.*\n/gm, '')}`;
      writeFileSync(file, older);
      // As an install writes it: the recorded hash is what lets update replace the file.
      manifest.files.find((f: { path: string }) => f.path.endsWith(`hewpin-${role}.toml`)).sha256 = sha256(older);
    }
    writeFileSync(manifestPath, JSON.stringify(manifest));

    run(['update']);
    expectNoModelLines(repo);
  });
});
