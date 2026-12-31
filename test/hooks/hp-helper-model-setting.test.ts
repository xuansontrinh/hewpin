import { describe, expect, it } from 'vitest';
import { ROLES } from './helper-model-fixtures.js';
import { runHp } from './helpers.js';
import { refused, settingsOf, taskText, write, writerTask } from './hp-write-helpers.js';
import { withoutProgress } from './task-file-fixtures.js';

const linesOf = (text: string, role: string) => settingsOf(text).filter((l) => l.includes(`${role} model:`));

describe("a task's model settings", () => {
  it.each(ROLES)('writes the %s model line with an icon, changes it and removes it', (role) => {
    const { repo } = writerTask();
    const before = taskText(repo);

    const added = write(repo, ['set', `${role} model`, 'opus']);
    const withIcon = new RegExp(`^[^\\x00-\\x7F]\\S* ${role} model: opus$`);
    expect(linesOf(added, role)).toEqual([expect.stringMatching(withIcon)]);
    expect(added).toMatch(new RegExp(`^\`\`\`yaml\\n(?:.+\\n)*.+ ${role} model: opus\\n(?:.+\\n)*\`\`\`$`, 'm'));

    const changed = write(repo, ['set', `${role} model`, 'openai/gpt-6.2-sol']);
    expect(changed).toContain(linesOf(added, role)[0]!.replace('opus', 'openai/gpt-6.2-sol'));
    expect(linesOf(changed, role)).toHaveLength(1);

    const removed = write(repo, ['set', `${role} model`, '--unset']);
    expect(withoutProgress(removed)).toBe(withoutProgress(before));
  });

  it.each(['planner', 'main'])('refuses a model setting for the role %s and lists the four it takes', (role) => {
    const { repo } = writerTask();
    const listed = ROLES.map((r) => `(?=.*\\b${r} model\\b)`).join('');
    refused(repo, ['set', `${role} model`, 'opus'], new RegExp(`${listed}.*unknown setting '${role} model'`));
  });

  it('are printed in the starting context of the main thread', () => {
    const { repo } = writerTask();
    const models = { scout: 'haiku', tester: 'sonnet', implementer: 'opus', reviewer: 'astra' };
    for (const [role, model] of Object.entries(models)) write(repo, ['set', `${role} model`, model]);
    const r = runHp(repo, ['context', 'main']);
    expect(r.code, r.stderr).toBe(0);
    for (const [role, model] of Object.entries(models)) expect(r.stdout).toContain(`${role} model: ${model}`);
  });
});
