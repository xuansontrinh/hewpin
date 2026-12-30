import { git } from '../../content/hooks/lib.mjs';

export { gitTopLevel, mainWorktreeRoot, WORKTREE_INSTALL } from '../../content/hooks/lib.mjs';

export function crlfCheckouts(root: string, paths: string[]): Set<string> {
  // https://git-scm.com/docs/git-ls-files: a modified file has a C entry in addition to its cached H entry.
  const args = ['--literal-pathspecs', 'ls-files', '-z', '-t', '--cached', '--modified', '--eol', '--', ...paths];
  const entries = new Set(git(root, args).split('\0'));
  const converted = new Set<string>();
  for (const entry of entries) {
    if (/^H i\/lf +w\/crlf /.test(entry) && !entries.has('C' + entry.slice(1))) {
      converted.add(entry.slice(entry.indexOf('\t') + 1));
    }
  }
  return converted;
}
