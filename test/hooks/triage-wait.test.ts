import { describe, expect, it } from 'vitest';
import { body, itemsWith, sentencesWith } from '../triage-text.js';
import { context, contextTask, nextStep } from './context-fixtures.js';
import { lw } from './lw-save-helpers.js';
import { expectOpenQuestion, interrupt, waitingTask } from './set-aside-fixtures.js';

const TRIAGE_WAIT = 'triaging issues';
const STILL = 'Still triaging issues in this conversation? Finish that and leave this task alone.';
const AWAIT = `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user --aside "${TRIAGE_WAIT}"`;
const RESUME = /hewpin\.mjs" resume\b/;

describe.each(['plan', 'test', 'build', 'review'] as const)('a task in %s that triage interrupted', (stage) => {
  it('is gone on with by a new session, which is told to leave it to a triage still running', () => {
    const { repo } = contextTask(stage);
    const next = nextStep(repo);

    lw(repo, ['await-user', '--aside', TRIAGE_WAIT]);
    expect(nextStep(repo)).toBe(next);
    expect(context(repo, 'main').split('\n')).toContain(STILL);
    expect(context(repo, 'main')).not.toContain(`Waiting on the user: ${TRIAGE_WAIT}`);

    lw(repo, ['resume']);
    expect(nextStep(repo)).toBe(next);
    expect(context(repo, 'main')).not.toContain(STILL);
  });
});

describe.each(['test', 'build', 'review', 'done'] as const)('a question open in %s when triage starts', (stage) => {
  it('is the one a new session waits for, and is open again after triage', () => {
    const repo = waitingTask(stage);
    interrupt(repo, TRIAGE_WAIT);
    expectOpenQuestion(repo);
    expect(context(repo, 'main').split('\n')).toContain(STILL);

    lw(repo, ['resume']);
    expectOpenQuestion(repo);
    expect(context(repo, 'main')).not.toContain(STILL);
  });
});

describe('the wait of hewpin-triage', () => {
  it('starts on a task in progress before the first question', () => {
    const [start] = itemsWith(/await-user --aside "triaging issues"/, /\bin progress\b|\btask\b/i);
    expect(start).toContain(AWAIT);
    const [question] = itemsWith(/\bone question\b/i, /\banother tracker\b/i);
    expect(question).toBeDefined();
    expect(body().indexOf(AWAIT)).toBeLessThan(body().indexOf(question!));
  });

  it('ends with resume before the flow skill is followed or triage ends', () => {
    expect(itemsWith(RESUME, /\bbefore\b/i, /\bhewpin-flow\b/, /\bends?\b/i)).not.toEqual([]);
  });

  it('brings back an interrupted question, which is asked again', () => {
    expect(sentencesWith(/\binterrupted\b|`awaitingUser`/i, /\bask\b[^.]*\bagain\b/i)).not.toEqual([]);
  });
});
