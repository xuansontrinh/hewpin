import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeRepo, runHp } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { settingsOf, taskText } from './hp-write-helpers.js';
import { has, lockedTask } from './pause-fixtures.js';

function seed(repo: string, rel: string, text: string): void {
  const file = join(repo, '.hewpin', rel);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, text);
}

const inCompleted = (rel: string) => rel.replace('tasks/', 'tasks/completed/');

describe('a closed task', () => {
  it.each(['done', 'stopped'])('moves to completed/ with its folder when done runs, status %s', (closed) => {
    const repo = lockedTask();
    hp(repo, ['set', 'status', closed]);

    hp(repo, ['done']);

    expect(has(repo, 'tasks/t.md')).toBe(false);
    expect(has(repo, 'tasks/t')).toBe(false);
    expect(has(repo, 'tasks/completed/t/decisions.md')).toBe(true);
    const settings = settingsOf(taskText(repo, 'tasks/completed/t.md')).join('\n');
    expect(settings).toMatch(new RegExp(`^(\\S+ )?status: ${closed}$`, 'm'));
  });

  it('that is a stub moves to completed/ as soon as it is dropped', () => {
    const repo = makeRepo();
    const { stub } = JSON.parse(hp(repo, ['park', 'Some idea']));

    hp(repo, ['set', 'status', 'dropped', '--file', stub]);

    expect(has(repo, stub)).toBe(false);
    expect(settingsOf(taskText(repo, inCompleted(stub))).join('\n')).toMatch(/^(\S+ )?status: dropped$/m);
  });
});

const closedFile = (status: string) => `# Old\n\n\`\`\`yaml\n🚦 status: ${status}\n\`\`\`\n`;
const CLOSED_FILES = {
  'tasks/old-done.md': closedFile('done'),
  'tasks/old-dropped.md': closedFile('dropped'),
  'tasks/old-stopped.md': closedFile('stopped'),
  'tasks/old-moved.md': '# Old\n\nstatus: moved\n',
};
const KEPT_FILES = {
  'tasks/stub.md': closedFile('proposed'),
  'tasks/unfinished.md': closedFile('active'),
};

function seedOld(repo: string): void {
  for (const [rel, text] of Object.entries({ ...CLOSED_FILES, ...KEPT_FILES })) seed(repo, rel, text);
  seed(repo, 'tasks/old-done/decisions.md', 'old details\n');
}

const start = (repo: string) => hp(repo, ['start', 'tasks/t.md'], 'Title\n');

const SWEEPS: [string, (repo: string) => void][] = [
  [
    'start',
    (repo) => {
      seedOld(repo);
      start(repo);
    },
  ],
  [
    'pause',
    (repo) => {
      start(repo);
      seedOld(repo);
      hp(repo, ['pause', 'later']);
    },
  ],
  [
    'continue',
    (repo) => {
      start(repo);
      hp(repo, ['pause', 'later']);
      seedOld(repo);
      hp(repo, ['continue', 'tasks/t.md']);
    },
  ],
  [
    'done',
    (repo) => {
      start(repo);
      seedOld(repo);
      hp(repo, ['done']);
    },
  ],
];

describe('closed files that still lie in tasks/', () => {
  it.each(SWEEPS)('move to completed/ at the next %s, while stubs and unfinished tasks stay', (_command, run) => {
    const repo = makeRepo();

    run(repo);

    for (const [rel, text] of Object.entries(CLOSED_FILES)) {
      expect(has(repo, rel), rel).toBe(false);
      expect(taskText(repo, inCompleted(rel))).toBe(text);
    }
    expect(taskText(repo, 'tasks/completed/old-done/decisions.md')).toBe('old details\n');
    expect(has(repo, 'tasks/old-done')).toBe(false);
    for (const [rel, text] of Object.entries(KEPT_FILES)) expect(taskText(repo, rel)).toBe(text);
  });
});

/** The names a file of the title "Same" can get now: the current minute, and the next one should the clock move on. */
function namesNow(): string[] {
  const p = (n: number) => String(n).padStart(2, '0');
  return [0, 60_000].map((later) => {
    const d = new Date(Date.now() + later);
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}-Same`;
  });
}

const NEW_FILES: [string, (repo: string) => string][] = [
  ['task', (repo) => JSON.parse(hp(repo, ['start'], 'Same\n')).task],
  ['stub', (repo) => JSON.parse(hp(repo, ['park', 'Same'])).stub],
];

describe.each(['paused', 'completed'])('a name taken in %s/', (folder) => {
  it.each(NEW_FILES)('is not used for a new %s', (_kind, create) => {
    const repo = makeRepo();
    const names = namesNow();
    for (const name of names)
      seed(repo, `tasks/${folder}/${name}.md`, closedFile(folder === 'paused' ? 'paused' : 'done'));

    const created = create(repo);

    expect(names.map((name) => `tasks/${name}-2.md`)).toContain(created);
  });
});

const PUT_AWAY: [string, (repo: string) => void][] = [
  ['paused', (repo) => hp(repo, ['pause', 'later'])],
  [
    'completed',
    (repo) => {
      hp(repo, ['set', 'status', 'done']);
      hp(repo, ['done']);
    },
  ],
];

describe.each(PUT_AWAY)('the path tasks/<name>.md of a %s task', (folder, putAway) => {
  const moved = `tasks/${folder}/t.md`;

  it('is found by show --file', () => {
    const repo = lockedTask();
    putAway(repo);

    const r = runHp(repo, ['show', 'D3', '--file', 'tasks/t.md']);

    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout).toContain('new-choice');
    expect(r.stdout).toContain('new-reason');
  });

  it('is found by a writer command', () => {
    const repo = lockedTask();
    putAway(repo);

    hp(repo, ['section', 'Notes for Done', '--append', '--file', 'tasks/t.md'], 'a late note\n');

    expect(has(repo, 'tasks/t.md')).toBe(false);
    expect(taskText(repo, moved)).toContain('a late note');
  });
});
