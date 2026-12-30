import { hp } from './hp-save-helpers.js';

export const LABEL = '🔒 [locked-test]';

/** A work item for a picked finding inside a locked test; `whole` is the scope on a large task. */
export function addPickedItem(s: { repo: string; scope?: 'whole' }, text: string): string {
  const slice = s.scope ? ['--slice', s.scope] : [];
  const args = ['add', 'work-item', '--tag', 'locked-test', '--from', 'Reviewer', ...slice];
  return JSON.parse(hp(s.repo, args, `${text}\n`)).id;
}
