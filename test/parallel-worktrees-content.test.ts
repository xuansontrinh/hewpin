import { describe, expect, it } from 'vitest';
import { readSkill } from './helpers.js';

const HEWPIN = 'node "{{HEWPIN_HOME}}/hooks/hewpin.mjs"';

describe('goal intake in flow, plan and fix', () => {
  for (const name of ['flow', 'plan', 'fix']) {
    describe(`hewpin-${name}`, () => {
      it('lists open tasks across worktrees with hewpin.mjs tasks', () => {
        expect(readSkill(name)).toContain(`${HEWPIN} tasks`);
      });

      it('never offers to close or shelve an unrelated task', () => {
        expect(readSkill(name)).toMatch(/never (offer to )?(close|shelve)[^\n]*unrelated/i);
      });

      it('offers a new worktree when this one is occupied and creates it with hewpin.mjs worktree', () => {
        const body = readSkill(name);
        expect(body).toMatch(/occupied/i);
        expect(body).toContain(`${HEWPIN} worktree`);
      });

      it('prints the start command for each tool', () => {
        const body = readSkill(name);
        expect(body).toContain('cd <path> && claude "/hewpin-flow"');
        expect(body).toContain("cd <path> && codex '$hewpin-flow'");
        expect(body).not.toContain('codex "$hewpin-flow"');
      });

      it('sends a related task in another worktree to its start command', () => {
        expect(readSkill(name)).toMatch(/related[^\n]*(another|other) worktree[^\n]*start command/i);
      });
    });
  }
});

describe('config is read through hewpin.mjs config', () => {
  for (const [name, command] of [
    ['plan', 'config'],
    ['review', 'brief reviewer'],
    ['done', 'brief'],
  ]) {
    it(`hewpin-${name} calls hewpin.mjs ${command} and does not open <hewpin>/config.json`, () => {
      const body = readSkill(name!);
      expect(body).toContain(`${HEWPIN} ${command}`);
      expect(body).not.toContain('<hewpin>/config.json');
    });
  }
});

describe('done and park', () => {
  it('done offers hewpin.mjs carry for the proposed stubs of a linked worktree', () => {
    const body = readSkill('done');
    expect(body).toContain(`${HEWPIN} carry`);
    expect(body).toMatch(/main checkout/i);
  });

  it('park no longer says the stub is shared by all worktrees', () => {
    const body = readSkill('park');
    expect(body).not.toMatch(/shared by all worktrees/i);
    expect(body).toMatch(/new worktree|another worktree/i);
  });
});
