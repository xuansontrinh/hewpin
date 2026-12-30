import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { describe, expect, it, vi } from 'vitest';
import { repoPath } from './helpers.js';
import { blockReason, loadFixture, makeBareRepo } from './hooks/helpers.js';
import { GOAL, LOCKED, SILENT, stubNoSession, TASK } from './hooks/session-fixtures.js';
import { expectLockedTestBlocked, filesIn, GUARDED_ROLES, MODES, piFields, piTarget } from './pi-install-helpers.js';

const helpers = { plan: 'scout', test: 'tester', build: 'implementer', review: 'reviewer' };
const skills = ['flow', 'fix', ...Object.keys(helpers), 'done', 'park', 'explore', 'tidy', 'triage'];
const obsolete = /\blw\.mjs\b|\bLOOPWRIGHT_|\bloopwright-|\.loopwright\b|\.(?:config|agents)\/loopwright\b|\{\{/;

describe.each(MODES)('Hewpin integrations in a %s install', (mode) => {
  function install() {
    const target = piTarget(mode, makeBareRepo());
    target.run(['init']);
    const root = mode === 'repo' ? target.repo : target.home;
    const prefix = mode === 'repo' ? '.agents/hewpin' : join(root, '.config/hewpin');
    const tools = mode === 'repo' ? join(root, prefix) : prefix;
    return { ...target, root, prefix, tools };
  }

  it('connects each stage to its installed helpers, prompts and state tool in Claude Code, Codex and pi', () => {
    const { root, prefix, dir, tools } = install();
    const shared = filesIn(join(root, '.agents/skills'));
    const names = skills.map((skill) => `hewpin-${skill}/SKILL.md`);
    expect(Object.keys(shared).filter((file) => file.endsWith('/SKILL.md'))).toEqual(names.sort());
    expect(filesIn(join(root, '.claude/skills'))).toEqual(shared);
    const prompts = filesIn(join(tools, 'prompts'));
    for (const [file, text] of Object.entries({ ...shared, ...prompts })) expect(text, file).not.toMatch(obsolete);
    for (const skill of skills) {
      const md = shared[`hewpin-${skill}/SKILL.md`]!;
      expect(piFields(md).name).toBe(`hewpin-${skill}`);
    }
    const flow = shared['hewpin-flow/SKILL.md']!;
    expect(flow).toContain('/hewpin-flow');
    expect(flow).toContain('$hewpin-flow');
    expect(prompts['pi-sessions.md']).toContain('/skill:hewpin-flow');
    const context = `node "${prefix}/hooks/hewpin.mjs" context`;
    expect(prompts['reviewer.md']).toContain(`${context} reviewer`);
    for (const [stage, role] of Object.entries(helpers)) {
      const name = `hewpin-${role}`;
      const skill = shared[`hewpin-${stage}/SKILL.md`];
      expect(skill).toContain(name);
      expect(skill).toContain(`${context} main`);
      const claude = readFileSync(join(root, '.claude/agents', `${name}.md`), 'utf8');
      const codex = parse(readFileSync(join(root, '.codex/agents', `${name}.toml`), 'utf8'));
      const pi = readFileSync(join(dir, 'agents', `${name}.md`), 'utf8');
      expect([piFields(claude).name, codex.name, piFields(pi).name]).toEqual([name, name, name]);
      const instruction =
        role === 'scout'
          ? `${prefix}/prompts/standards.md`
          : role === 'reviewer'
            ? `${prefix}/prompts/reviewer.md`
            : `${context} ${role}`;
      for (const body of [claude, codex.developer_instructions, pi]) {
        expect(body).toContain(instruction);
        expect(body).not.toMatch(obsolete);
      }
      if (GUARDED_ROLES.includes(role)) {
        expect(piFields(pi).extensions).toEqual([`../extensions/hewpin/${role}.js`]);
        expect(existsSync(join(dir, 'extensions/hewpin', `${role}.js`))).toBe(true);
      } else expect(piFields(pi).extensions).toBeUndefined();
    }
  });

  it('registers each hook once at its executable path and keeps the same wiring across updates', () => {
    const { root, prefix, tools, dir, run } = install();
    const wiringFiles = () => ({
      claude: readFileSync(join(root, '.claude/settings.json'), 'utf8'),
      codex: readFileSync(join(root, '.codex/config.toml'), 'utf8'),
      pi: readdirSync(join(dir, 'extensions')),
    });
    const before = wiringFiles();
    expect(before.pi).toEqual(['hewpin']);
    for (const tool of ['claude', 'codex'] as const) {
      const claude = tool === 'claude';
      const repoRoot = claude ? '$CLAUDE_PROJECT_DIR/' : './$(git rev-parse --show-cdup)';
      const base = mode === 'repo' ? repoRoot + prefix : prefix;
      const group = (script: string, matcher?: string) => {
        const path = join(tools, 'hooks', `${script}.mjs`);
        expect(existsSync(path), path).toBe(true);
        return { matcher, hooks: [{ type: 'command', command: `node "${base}/hooks/${script}.mjs" --tool ${tool}` }] };
      };
      const wiring = claude ? JSON.parse(before.claude) : parse(before.codex);
      expect(before[tool]).not.toMatch(obsolete);
      const edits = group('guard-locked-tests', claude ? 'Edit|Write|MultiEdit' : '^apply_patch$');
      expect(wiring.hooks).toEqual({
        PreToolUse: claude ? [edits, group('plain-questions', 'AskUserQuestion')] : [edits],
        Stop: [group('stop-gate')],
        SessionStart: [group('reinject-context', 'compact')],
        ...(claude ? { PreCompact: [group('precompact-instructions')] } : {}),
      });
    }
    for (const command of ['init', 'update', 'update']) {
      run([command]);
      expect(wiringFiles()).toEqual(before);
    }
  });

  it('restores context and enforces the same task locks through the installed state tool and protections', async () => {
    const { repo, home, tools, dir } = install();
    const stateTool = join(tools, 'hooks/hewpin.mjs');
    expect(existsSync(stateTool), stateTool).toBe(true);
    stubNoSession();
    vi.stubEnv('HOME', home);
    vi.stubEnv('USERPROFILE', home);
    vi.stubEnv('CODEX_HOME', join(home, '.codex'));
    vi.stubEnv('HEWPIN_HOOKS', undefined);
    vi.stubEnv('HEWPIN_ROLE', undefined);
    const state = (args: string[], input?: string) => {
      const result = spawnSync(process.execPath, [stateTool, ...args], { cwd: repo, input, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      return result.stdout;
    };
    state(['start', TASK], 'Widget\n');
    state(['section', 'Goal', '--set'], GOAL);
    state(['stage', 'test']);
    mkdirSync(join(repo, 'test'));
    writeFileSync(join(repo, LOCKED), 'a\n');
    state(['lock', LOCKED]);
    state(['stage', 'build']);
    expect(JSON.parse(state(['check-locks'])).ok).toBe(true);
    expect(readFileSync(join(repo, '.hewpin', TASK), 'utf8')).toContain(GOAL);
    expect(readdirSync(join(repo, '.hewpin/state'))).not.toHaveLength(0);
    expect(existsSync(join(repo, '.loopwright'))).toBe(false);
    const context = state(['context', 'main']);
    expect(context).toContain(GOAL);
    expect(context).toContain('hewpin-build');
    expect(context).not.toMatch(obsolete);
    for (const tool of ['claude', 'codex']) {
      const hook = (script: string, event: string, env: Record<string, string> = {}) => {
        const payload = loadFixture(repoPath(`test/fixtures/hooks/${tool}-${event}.json`), repo);
        const result = spawnSync(process.execPath, [join(tools, 'hooks', `${script}.mjs`), '--tool', tool], {
          cwd: repo,
          input: JSON.stringify(payload),
          encoding: 'utf8',
          env: { ...process.env, ...env },
        });
        return { code: result.status, stdout: result.stdout, stderr: result.stderr };
      };
      const guard = (env: Record<string, string>) => hook('guard-locked-tests', 'pretooluse', env);
      const blocked = guard({ LOOPWRIGHT_HOOKS: 'off' });
      expect(blocked.code).toBe(tool === 'claude' ? 0 : 2);
      expect(blockReason(blocked)).toContain(`${LOCKED} is a locked acceptance test`);
      expect(guard({ HEWPIN_HOOKS: 'off' })).toEqual(SILENT);
      expect(blockReason(hook('stop-gate', 'stop'))).toContain('hewpin-review');
      expect(hook('stop-gate', 'stop', { HEWPIN_ROLE: 'implementer' })).toEqual(SILENT);
      const restored = hook('reinject-context', 'compact');
      expect(restored.code, restored.stderr).toBe(0);
      expect(restored.stdout).toContain(GOAL);
      expect(restored.stdout).toContain('hewpin-build');
    }
    for (const entry of ['index', ...GUARDED_ROLES])
      await expectLockedTestBlocked(repo, join(dir, 'extensions/hewpin', `${entry}.js`));
  });
});
