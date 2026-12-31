#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import type { CommandOptions } from './core/options.js';
import { PROFILE_NAMES } from './core/profiles.js';
import { runInit } from './commands/init.js';
import { runUpdate } from './commands/update.js';
import { runUninstall } from './commands/uninstall.js';
import { runMigrate } from './commands/migrate.js';

const HELP = `hewpin - agent workflow installer for Claude Code, Codex (WIP) and pi

Usage:
  hewpin init        Install the workflow into the current repo (or globally)
  hewpin update      Refresh installed files to the current version and delete
                     files it no longer ships (reuses init's --no-hook/--no-symlink unless passed again)
  hewpin migrate     Preview and confirm migration from loopwright in all worktrees
                     (use --global separately for the user installation)
  hewpin uninstall   Remove installed files

Options:
  --global        Install into the user home instead of the current repo
  --no-hook       Skip hook wiring and the pi extension
  --no-symlink    Skip the .claude/skills symlink
  --profile <name>
                  Effort profile for the subagents: ${PROFILE_NAMES.join(', ')} (default balanced).
                  Plan chooses a profile for each task; this is the install-time default.
                  update keeps the recorded profile
  --dry-run       Show what would change without writing
  --force         Overwrite conflicting files without prompting (not for migrate)
  -v, --version   Print version
  -h, --help      Show this help
`;

function readVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  return pkg.version as string;
}

export async function main(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        global: { type: 'boolean', default: false },
        'no-hook': { type: 'boolean', default: false },
        'no-symlink': { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
        force: { type: 'boolean', default: false },
        profile: { type: 'string' },
        version: { type: 'boolean', short: 'v', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (err) {
    console.error((err as Error).message);
    return 1;
  }
  const { values, positionals } = parsed;

  if (values.version) {
    console.log(readVersion());
    return 0;
  }
  const command = positionals[0];
  if (values.help || !command) {
    console.log(HELP);
    return 0;
  }

  const unused = positionals.slice(1);
  if (unused.length) {
    console.error(`Unused argument: ${unused.join(' ')}`);
    return 1;
  }
  if (command === 'uninstall' || command === 'migrate') {
    const given = [
      command === 'migrate' && values.force && '--force',
      values.profile !== undefined && '--profile',
      values['no-hook'] && '--no-hook',
      values['no-symlink'] && '--no-symlink',
    ].filter(Boolean);
    if (given.length) {
      console.error(`Unused argument: ${given.join(' ')}`);
      return 1;
    }
  }

  if (values.profile !== undefined && !PROFILE_NAMES.includes(values.profile)) {
    console.error(`Invalid --profile ${JSON.stringify(values.profile)} (allowed: ${PROFILE_NAMES.join(', ')})`);
    return 1;
  }

  const opts: CommandOptions = {
    mode: values.global ? 'global' : 'repo',
    cwd: process.cwd(),
    home: homedir(),
    dryRun: values['dry-run'],
    force: values.force,
    hook: !values['no-hook'],
    symlink: !values['no-symlink'],
    profile: values.profile,
    explicit: {
      hook: values['no-hook'],
      symlink: values['no-symlink'],
      profile: values.profile !== undefined,
    },
  };

  switch (command) {
    case 'init':
      return runInit(opts);
    case 'update':
      return runUpdate(opts);
    case 'uninstall':
      return runUninstall(opts);
    case 'migrate':
      return runMigrate(opts);
    default:
      console.error(`Unknown command: ${command}\n\n${HELP}`);
      return 1;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  },
);
