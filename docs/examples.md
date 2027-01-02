# Examples from real projects

These two changes show how to turn a risk into a specific check. Each link points to the implementation and tests.

## Can a failed restore overwrite a draft?

A developer has one version of a file staged and a second draft in the working tree. A failed stash restore during testing replaced the second draft with the staged version. The reproduction used a disposable repo.

The fix checks whether the entire restore can succeed before writing anything. Repeating the same steps now leaves the second draft intact.

[See the restore test and fix in loopwright, before the rename](https://github.com/xuansontrinh/loopwright/pull/312).

## When is it safe to delete a helper session?

A helper can keep writing after its parent process exits. A test covers that sequence so cleanup can’t treat the parent’s exit as proof that the helper has stopped.

If cleanup can’t tell whether the helper has exited, it keeps the session.

[See the TaskCrew cleanup change](https://github.com/xuansontrinh/pi-extensions/commit/470b35a).
