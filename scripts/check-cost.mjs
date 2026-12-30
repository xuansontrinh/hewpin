#!/usr/bin/env node
// Cost check: how big Hewpin's instructions and main command outputs are and how long the commands take, on main
// and now, without a model. Maintainer tool for docs/benchmarking.md; not shipped in the package.
//
// Usage: npm run check:cost
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { git, gitTopLevel } from '../content/hooks/lib.mjs';

const RUNS = 5;
const LOCKED_COUNTS = [0, 68];
const COMMANDS = [
  ['status'],
  ['await-user', 'a question'],
  ['resume'],
  ['stage', 'build'],
  ...['tester', 'implementer', 'reviewer'].map((role) => ['brief', role]),
  ...['main', 'tester', 'implementer', 'reviewer'].map((role) => ['context', role]),
];
// Commands print their own paths, so all versions and lock counts get folder names of the same length.
const VERSIONS = ['old', 'new'];
// The topic pages CLAUDE.md links; a version from before they existed lacks the folder.
const TOPIC_PAGES = 'docs/agents';

/** The commit where the checked-out branch left main: the local one or origin's as last fetched, whichever is newer. */
export function baseCommit(repo) {
  const refs = ['refs/heads/main', 'refs/remotes/origin/main'];
  const mains = git(repo, ['for-each-ref', '--format=%(refname)', ...refs]).split('\n');
  if (!mains.includes(refs[0])) throw new Error('there is no branch named main to compare with');
  // With several commits after the first, git compares it with a merge of them, which gives the newer commit:
  // https://git-scm.com/docs/git-merge-base (Discussion)
  return git(repo, ['merge-base', 'HEAD', ...mains]);
}

/** Writes the measured files of `base` and of the working tree into `root`, without touching git's own index. */
function copyVersions(repo, base, root) {
  const [old, now] = VERSIONS.map((version) => join(root, version));
  const index = { GIT_INDEX_FILE: join(root, 'index') };
  git(repo, ['read-tree', base], index);
  git(repo, ['checkout-index', '--all', `--prefix=${old}/`], index);
  const paths = ['content', 'CLAUDE.md', ...(existsSync(join(repo, TOPIC_PAGES)) ? [TOPIC_PAGES] : [])];
  for (const path of paths) cpSync(join(repo, path), join(now, path), { recursive: true });
}

/** The bytes of each skill, agent file and prompt, of CLAUDE.md and of its topic pages, in one version's folder. */
export function fileSizes(version) {
  const sizes = (root, folder) =>
    readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .map((file) => [relative(root, file).replaceAll('\\', '/'), statSync(file).size]);
  return Object.fromEntries([
    ['CLAUDE.md', statSync(join(version, 'CLAUDE.md')).size],
    ...['skills', 'agents', 'prompts'].flatMap((folder) => sizes(join(version, 'content'), folder)),
    ...(existsSync(join(version, TOPIC_PAGES)) ? sizes(version, TOPIC_PAGES) : []),
  ]);
}

/** Runs a program to its end in `cwd`, with a home folder of its own and no setting of the user's git or Hewpin. */
function run(root, cwd, command, args, input) {
  const home = join(root, 'home');
  const inherited = Object.entries(process.env).filter(([name]) => !/^(GIT|HEWPIN|LOOPWRIGHT)_/.test(name));
  const env = { ...Object.fromEntries(inherited), HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex') };
  const r = spawnSync(command, args, { cwd, env, input, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${args.join(' ')} failed: ${r.error?.message ?? r.stderr}`);
  return r.stdout;
}

/** A throwaway repository with a task in Build and `count` locked files; returns how to run `version`'s state tool in it. */
function taskRepo(root, version, count) {
  const repo = join(root, `${version}-repo-${String(count).padStart(2, '0')}`);
  mkdirSync(join(repo, 'test/hooks'), { recursive: true });
  const locked = Array.from({ length: count }, (_, i) => `test/hooks/a-locked-behavior-${i}.test.ts`);
  for (const file of ['README.md', ...locked]) writeFileSync(join(repo, file), `${file}\n`);
  const identity = ['-c', 'user.name=Cost check', '-c', 'user.email=cost@example.com'];
  for (const args of [
    ['init', '-q', '-b', 'main'],
    ['add', '-A'],
    ['commit', '-q', '-m', 'files'],
  ])
    run(root, repo, 'git', [...identity, ...args]);

  const hooks = join(root, version, 'content/hooks');
  const legacy = version === 'old' && !existsSync(join(hooks, 'hewpin.mjs'));
  const tool = join(hooks, legacy ? 'lw.mjs' : 'hewpin.mjs');
  const state = (args, input) => run(root, repo, process.execPath, [tool, ...args], input);
  state(['start', 'tasks/cost.md'], 'Measure the cost\n');
  state(['section', 'Goal', '--set'], 'Show what each command prints.\n');
  state(['add', 'ac', '--interface', 'src/cost.ts', '--test', 'test/cost.test.ts'], 'The output is short.\n');
  state(['add', 'decision', '--tag', 'asked'], 'Print a short answer.\n');
  state(['add', 'work-item'], 'Shorten the output [src/cost.ts]\n');
  state(['stage', 'test']);
  if (count) state(['lock', ...locked]);
  state(['stage', 'build']);
  return state;
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The bytes and median run time of each command, for one number of locked files, in both versions. */
function measureCommands(root, count) {
  const tools = VERSIONS.map((version) => taskRepo(root, version, count));
  const results = COMMANDS.map(() => VERSIONS.map(() => ({ bytes: 0, times: [] })));
  // The versions take turns, so a slow moment of the machine hits both.
  for (let i = 0; i < RUNS; i++)
    for (const [c, args] of COMMANDS.entries())
      for (const [v, state] of tools.entries()) {
        const start = performance.now();
        const output = state(args);
        results[c][v].times.push(performance.now() - start);
        results[c][v].bytes = Buffer.byteLength(output);
      }
  return COMMANDS.map((args, c) => {
    const [old, now] = results[c];
    const name = ['brief', 'context'].includes(args[0]) ? args.join(' ') : args[0];
    const times = [old, now].map(({ times }) => `${median(times).toFixed(1)} ms`.padStart(10));
    return row(`${name}, ${count} locked files`, old.bytes, now.bytes, times.join(''));
  });
}

const number = (value) => value.toLocaleString('en-US');
const columns = (label, cells) => label.padEnd(44) + cells.map((cell) => cell.padStart(10)).join('');

/** One line of the report; a file that exists in one version only has no bytes in the other. */
export function row(label, old, now, extra = '') {
  const difference = (now ?? 0) - (old ?? 0);
  const only = old === undefined ? '  added' : now === undefined ? '  removed' : '';
  const cells = [number(old ?? 0), number(now ?? 0), `${difference > 0 ? '+' : ''}${number(difference)}`];
  return columns(label, cells) + extra + only;
}

function main() {
  const repo = gitTopLevel(process.cwd());
  const base = baseCommit(repo);
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'hewpin-check-cost-')));
  try {
    mkdirSync(join(root, 'home'));
    copyVersions(repo, base, root);
    const [old, now] = VERSIONS.map((version) => fileSizes(join(root, version)));
    // Compare each skill to its counterpart even when main predates the rename.
    for (const file of Object.keys(old)) {
      const renamed = file.replace(/^skills\/loopwright-/, 'skills/hewpin-');
      if (renamed === file || !(renamed in now)) continue;
      old[renamed] = old[file];
      delete old[file];
    }
    const heading = ['main', 'now', 'change'];
    console.log(
      `Bytes on main (commit ${base.slice(0, 7)}, where this branch left it) and now, uncommitted changes included.\n`,
    );
    console.log(columns('Instructions', heading));
    for (const file of Object.keys({ ...now, ...old }).sort()) console.log(row(file, old[file], now[file]));
    console.log(`\n${columns('Command output', heading)}  median time of ${RUNS} runs, main and now`);
    for (const count of LOCKED_COUNTS) for (const line of measureCommands(root, count)) console.log(line);
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

// Run only as the entry point, so tests can import the functions.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(`check-cost: ${error.message}`);
    process.exitCode = 1;
  }
}
