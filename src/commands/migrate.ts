import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { migrationScope } from '../core/legacy.js';
import { applyMigration, putBack, rollback } from '../core/migration.js';
import type { CommandOptions } from '../core/options.js';
import { checkIdle, checkRecovery, interrupted, lockMigration, retainCopy, saveOriginals } from '../core/recovery.js';
import { resolveTargets } from '../core/targets.js';
import { planMigration } from '../install/migration-plan.js';
import { ask } from '../utils/prompt.js';

function preview({ targets, pending }: ReturnType<typeof migrationScope>, command: string) {
  const roots = targets.map((t) => t.root);
  const recovery = interrupted(pending, targets, command);
  const conflict = recovery?.steps.find((step) => step.competing);
  return {
    pending,
    roots,
    restoring: recovery?.steps,
    conflict,
    plans: recovery?.plans ?? planMigration(targets, pending),
  };
}

export async function runMigrate(opts: CommandOptions): Promise<number> {
  const command = `hewpin migrate${opts.mode === 'global' ? ' --global' : ''}`;
  const next =
    opts.mode === 'global'
      ? 'This covers only the global tools. Run `hewpin migrate` once in each repository that still has loopwright data.'
      : 'This covers the repository and its worktrees. If you still have global loopwright tools, run `hewpin migrate --global` separately.';
  const scope = migrationScope(opts, resolveTargets(opts));
  checkIdle(scope.pending);
  const proposed = preview(scope, command);
  const { pending, roots, restoring, conflict, plans } = proposed;
  checkIdle(pending);
  if (!plans.length) {
    console.log(`No loopwright files to migrate. Nothing changed. ${next}`);
    return 0;
  }
  if (conflict) {
    console.log(
      `Interrupted recovery: put back the competing save from ${conflict.competing!.file} at ${conflict.path} and stop for inspection. Keep ${pending}.`,
    );
  } else {
    console.log(
      restoring
        ? 'Interrupted Hewpin migration: restore the original loopwright files.'
        : 'Migrate loopwright to Hewpin:',
    );
    for (const root of roots) {
      const plan = plans.find((p) => p.root === root);
      console.log(`  ${root}`);
      if (!plan) {
        console.log('    No changes');
        continue;
      }
      for (const path of new Set([...plan.before.keys(), ...plan.after.keys()])) {
        const action = !plan.before.has(path) ? 'Create' : plan.after.has(path) ? 'Update' : 'Remove';
        console.log(`    ${action} ${path}`);
      }
    }
    console.log(`Keep a recovery copy under ${pending}-…`);
  }
  console.log('Close all affected coding-agent sessions and stop all helpers and reviews before continuing.');
  if (opts.dryRun) {
    if (!restoring) console.log(next);
    return 0;
  }
  const action = conflict ? 'Put back the competing save' : restoring ? 'Restore the originals' : 'Migrate';
  const answer = await ask(`Everything stopped? ${action}? [y/N] `);
  if (!/^y(es)?$/i.test(answer)) return 0;
  const release = lockMigration(pending);
  try {
    if (!isDeepStrictEqual(proposed, preview(migrationScope(opts, resolveTargets(opts)), command)))
      throw new Error('Files changed during confirmation. Preview again.');
    execute(proposed, command);
  } finally {
    release();
  }
  console.log(
    restoring
      ? `Originals restored. Run ${command} again before restarting.`
      : `Migration complete. ${next} Once both the tools and the repository data are migrated, restart your tools and resume unfinished tasks with Hewpin.`,
  );
  return 0;
}

function execute({ restoring, conflict, plans, pending }: ReturnType<typeof preview>, command: string) {
  const steps = restoring ?? saveOriginals(plans, pending);
  for (const dir of new Set(steps.map((step) => dirname(step.base)))) {
    if (dir !== pending) console.log(`Keep the separate recovery files in ${dir}`);
  }
  if (restoring) checkRecovery(steps);
  try {
    if (conflict) putBack(conflict, conflict.competing!.file);
    if (restoring) rollback(steps);
    else applyMigration(steps);
    retainCopy(pending);
  } catch (error) {
    const help = `Keep ${pending}. Compare any competing saves with the originals and displaced files there, resolve conflicts and run ${command} again.`;
    if (restoring) throw new Error(`${error}\n${help}`);
    try {
      rollback(steps);
      retainCopy(pending);
      console.error(`Migration failed. The originals were restored. Run ${command} again.`);
    } catch (failure) {
      throw new Error(`${error}\nRestore failed: ${failure}. ${help}`);
    }
    throw error;
  }
}
