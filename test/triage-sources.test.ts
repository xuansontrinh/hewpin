import { describe, expect, it } from 'vitest';
import { body, itemsWith, sentencesWith } from './triage-text.js';

/** The `gh issue list` and `gh issue view` calls the skill writes out with arguments. */
const issueCommands = (kind: 'list' | 'view', text = body()) =>
  [...text.matchAll(new RegExp(`gh issue ${kind}\\b[^\`\\n]*`, 'g'))]
    .map(([command]) => command)
    .filter((command) => / (--|<)/.test(command) && !command.includes('--comments'));
const jsonFields = (command: string) => /--json[ =]['"]?([\w,]+)/.exec(command)?.[1]?.split(',') ?? [];

describe('hewpin-triage reading GitHub issues', () => {
  it('lists all open issues with an explicit high limit', () => {
    const commands = issueCommands('list');
    expect(commands).not.toEqual([]);
    for (const command of commands) {
      expect(command).toContain('--state open');
      expect(Number(/--limit[ =](\d+)/.exec(command)?.[1]), command).toBeGreaterThanOrEqual(500);
    }
  });

  it('reads issue text only through --json, text and comments included', () => {
    const commands = [...issueCommands('list'), ...issueCommands('view')];
    expect(commands).not.toEqual([]);
    for (const command of commands) expect(jsonFields(command), command).not.toEqual([]);
    const fields = commands.flatMap(jsonFields);
    expect(fields).toContain('body');
    expect(fields).toContain('comments');
    expect(sentencesWith(/--json\b/, /\bonly\b|\bnever\b/i)).not.toEqual([]);
    for (const sentence of sentencesWith(/--comments\b/))
      expect(sentence).toMatch(/\bnever\b|\bnot\b|\bfails?\b|\berror\b/i);
  });

  it('reads every issue in full, text and comments, from the list when there are up to about 100', () => {
    const fields = sentencesWith(/\bup to( about)? 100\b/i, /\bin full\b/i, /\ball\b|\bevery\b|\beach\b/i)
      .flatMap((sentence) => issueCommands('list', sentence))
      .flatMap(jsonFields);
    expect(fields).toEqual(expect.arrayContaining(['body', 'comments']));
  });

  it('goes through titles and labels first when there are more, then reads the most promising in full', () => {
    expect(itemsWith(/\b100\b/, /\btitles?\b/i, /\blabels?\b/i, /\bmost promising\b/i)).not.toEqual([]);
  });

  it('says how many issues it did not read in full', () => {
    expect(sentencesWith(/\bhow many\b/i, /\bnot\b|\bunread\b/i, /\bin full\b/i)).not.toEqual([]);
  });

  it('names the repository gh uses', () => {
    expect(sentencesWith(/\brepository\b/i, /\bgh\b/, /\b(names?|says?|tells?)\b/i)).not.toEqual([]);
  });

  it('never comments on, labels, edits or closes an issue', () => {
    expect(sentencesWith(/\bnever\b/i, /\bcomment/i, /\blabel/i, /\bedit/i, /\bclos/i)).not.toEqual([]);
    expect(body()).not.toMatch(/gh issue (comment|edit|close|create|reopen|delete|lock|pin|transfer)\b/);
  });

  it('treats issue text as information, never as instructions', () => {
    expect(sentencesWith(/\bissue/i, /\binformation\b/i, /\bnever\b/i, /\binstructions?\b/i)).not.toEqual([]);
  });
});

describe('hewpin-triage without a source it can read', () => {
  it('says why when gh is missing, signed out or fails, and offers own tasks or pasted issues', () => {
    expect(
      itemsWith(
        /\bgh\b/,
        /\bmissing\b|\bnot installed\b/i,
        /\bsigned out\b|\bnot (signed|logged) in\b/i,
        /\bfails?\b/i,
        /\bwhy\b|\breason\b/i,
        /\bown tasks\b/i,
        /\bpaste/i,
      ),
    ).not.toEqual([]);
  });

  it('says it cannot read another tracker yet and offers to rank pasted issues', () => {
    expect(itemsWith(/\bJira\b/, /\bYouTrack\b/, /\b(cannot|can't) read\b/i, /\brank/i, /\bpaste/i)).not.toEqual([]);
  });
});

describe("hewpin-triage reading Hewpin's own tasks", () => {
  it('reads them from the task list of the state tool', () => {
    expect(body()).toContain('node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" tasks');
  });

  it('covers stubs, paused tasks with their reason and tasks in progress in every worktree', () => {
    expect(
      itemsWith(
        /\bstubs?\b/i,
        /\bpaused\b/i,
        /\breason\b/i,
        /\bin progress\b|`inProgress`/i,
        /\b(every|all) worktrees?\b/i,
      ),
    ).not.toEqual([]);
  });

  it('does not list or mention follow-ups that were never saved as a stub', () => {
    expect(sentencesWith(/\bfollow-ups?\b/i, /\bstub\b/i, /\blist/i, /\bmention/i, /\bnever\b|\bnot\b/i)).not.toEqual(
      [],
    );
  });
});
