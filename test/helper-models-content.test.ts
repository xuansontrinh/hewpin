import { describe, expect, it } from 'vitest';
import { createTempGitRepo, lines, readContent, readRepoFile, readSkill, runCli } from './helpers.js';
import { sectionOf } from './skill-text.js';

const plan = readSkill('plan');
const piSessions = readContent('prompts/pi-sessions.md');
const STARTERS = [
  ['plan', 'scout'],
  ['test', 'tester'],
  ['build', 'implementer'],
  ['review', 'reviewer'],
  ['explore', 'scout'],
] as const;
/** A line that names the stop for a model that cannot run, not a blocked check that cannot run. */
const MODEL_STOP = [/\bmodels?\b/, /cannot run|can't run|cannot be used|rejects/i] as const;

describe('helper models in Plan', () => {
  const input = sectionOf(plan, '1. Input');

  it('are named in one line above the goal and effort prompt, without a question', () => {
    const named = lines(input, /helper/i, /\bmodels?\b/, /one line/i, /\babove\b/i);
    expect(named.join('\n')).toMatch(/without (a |another |an extra )?question|no (extra |separate |new )?question/i);
    expect(input).toMatch(/hewpin\.mjs" model [^`\n]*--tool/);
  });

  it('are saved with set when the user chooses one', () => {
    expect(plan).toMatch(/hewpin\.mjs" set ['"][^'"\n]*\bmodel['"]/);
  });

  it('give the first scout the chosen model by name', () => {
    expect(sectionOf(plan, '2. Scout')).toMatch(/hewpin\.mjs" model scout [^`\n]*--name/);
  });
});

describe('helper starts', () => {
  it.each(STARTERS)('%s passes the model of the answer, and in Codex also its effort', (skill, role) => {
    const text = readSkill(skill);
    expect(text).toMatch(new RegExp(`hewpin\\.mjs" (brief|model) ${role} [^\`\\n]*--tool`));
    const codex = lines(text, 'fork_turns', /\bnone\b/, /Codex/, /\bmodel\b/, /effort/);
    expect(codex, `${skill} starts a Codex helper with model and effort`).not.toEqual([]);
  });

  it('asks brief for the reviewer of every tool with the tool', () => {
    expect(readSkill('review')).not.toMatch(/hewpin\.mjs" brief reviewer`/);
  });

  it.each(['plan', 'test', 'build', 'review'])('%s stops on a problem or a rejected model', (skill) => {
    expect(lines(readSkill(skill), '`problem`', /reject/i)).not.toEqual([]);
  });

  it('stops in pi on a problem or a rejected model, and starts no helper without it', () => {
    const start = sectionOf(piSessions, 'Start a helper');
    expect(lines(start, '`problem`', /reject/i)).not.toEqual([]);
    expect(start).not.toMatch(/rejects one, start the helper again without it/);
  });

  it('asks at that stop to try again, name another model or use the configured one', () => {
    const all = [piSessions, ...['flow', 'plan', 'test', 'build', 'review'].map(readSkill)].join('\n');
    expect(lines(all, 'await-user', /again/i, /another model/i, /configured/i)).not.toEqual([]);
  });
});

describe('the stop for a model that cannot run', () => {
  it("is in the flow's list of gates", () => {
    const gates = sectionOf(readSkill('flow'), 'Gates: stop and wait for the user');
    expect(lines(gates, ...MODEL_STOP)).not.toEqual([]);
  });

  it('is in the workflow docs', () => {
    expect(lines(readRepoFile('docs/workflow.md'), ...MODEL_STOP)).not.toEqual([]);
  });
});

describe('help text of --profile', () => {
  it("does not limit a task's profile to Claude Code and pi", () => {
    const help = runCli(createTempGitRepo(), ['--help']).stdout;
    const profile = help.split('--profile <name>')[1]!.split('--dry-run')[0]!.replace(/\s+/g, ' ');
    expect(profile).toContain('profile');
    expect(profile).not.toMatch(/Claude Code and pi/);
  });
});
