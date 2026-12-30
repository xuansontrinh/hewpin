import { describe, expect, it } from 'vitest';
import { docSection } from './docs-text.js';
import { lines, readContent, readRepoFile, readSkill } from './helpers.js';
import { itemsOf, sectionOf } from './skill-text.js';

const flow = () => readSkill('flow');

const STOP_LISTS: [string, () => string][] = [
  ['the Gates list of the flow skill', () => sectionOf(flow(), 'Gates: stop and wait for the user')],
  ['the stop list of the workflow page', () => docSection('docs/workflow.md', 'Where Hewpin stops and waits for you')],
];

const asked = (list: string, ...needles: RegExp[]) =>
  itemsOf(list).filter((item) => needles.every((needle) => needle.test(item)));

describe.each(['flow', 'plan', 'fix'])('the %s skill', (name) => {
  it('never suggests pausing an unrelated task', () => {
    expect(lines(readSkill(name), /\bnever\b/i, /unrelated/i, /\bpaus/i)).not.toEqual([]);
  });
});

describe('the flow skill', () => {
  it('pauses a task only when the user asks', () => {
    expect(lines(flow(), /\bpaus/i, /\bonly (when|if|after) [^.\n]{0,30}\b(asks?|asked)\b/i)).not.toEqual([]);
  });

  it.each([/hewpin\.mjs" pause /, /--stash\b/, /--keep-changes\b/, /hewpin\.mjs" continue /])('runs %s', (command) => {
    expect(flow()).toMatch(command);
  });

  it.each(['branchChanged', 'newCommits', 'baseMoved'])('acts on %s from continue', (field) => {
    expect(flow()).toContain(field);
  });

  it('offers to leave the new work out of the review only when continue printed canLeaveOut', () => {
    const condition = /\bonly (when|if)\b[^.,;]*\bcanLeaveOut\b[^.,;]*, leave it out of the review\b/i;

    expect(asked(sectionOf(flow(), 'Pause and continue'), /newCommits/, condition)).not.toEqual([]);
  });

  it('continues a task in progress without showing a list', () => {
    expect(lines(sectionOf(flow(), 'Resume'), /continue/i, /\bwithout [^.\n]{0,25}\blist|\bno list\b/i)).not.toEqual(
      [],
    );
  });

  it('offers the paused tasks of this folder next to the stubs', () => {
    expect(lines(sectionOf(flow(), 'Resume'), /\bpaused\b/i, /\bstubs?\b/i, /this (folder|worktree)/i)).not.toEqual([]);
  });

  it('offers them only when no task is in progress', () => {
    const none = /no (active )?task|no task (is )?in progress|\bnone\b/i;

    expect(lines(sectionOf(flow(), 'Resume'), /\bpaused\b/i, /\bonly\b/i, none)).not.toEqual([]);
  });
});

describe.each(STOP_LISTS)('%s', (_name, list) => {
  it('asks how to shelve uncommitted changes before a pause', () => {
    const choices = [/stash/i, /working branch/i, /new worktree/i, /\bleave/i, /\bwarning\b/i];

    expect(asked(list(), /\bpaus/i, /uncommitted/i, ...choices)).not.toEqual([]);
  });

  it('asks what to do with another branch or new commits after a task continues', () => {
    const leaveOnlyWhen = /\bonly (while|when|if)\b[^.,;]*\bno commits of its own\b[^.;]*\bleave\b/i;
    const question = [/branch/i, /new commits/i, /\breview\b/i, leaveOnlyWhen, /\binclude/i, /\bswitch/i];

    expect(asked(list(), /\bpaus|\bcontinu/i, ...question)).not.toEqual([]);
  });
});

describe('the plan skill', () => {
  it('sets an abandoned plan to dropped before the forced start', () => {
    const [abandoned] = lines(readSkill('plan'), /abandon/i, /start --force/);

    expect(abandoned).toMatch(/set status dropped[^]*start --force/);
  });
});

describe.each([
  ['the shipped glossary', () => readContent('prompts/glossary.md')],
  ['the root glossary', () => readRepoFile('GLOSSARY.md')],
])('%s', (_name, glossary) => {
  it('defines pause', () => {
    expect(glossary()).toMatch(/^- \*\*pause\*\*[^\n]*: \S/m);
  });
});
