import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { resolve } from 'node:path';

// A rename can remove one live file and publish another in the same syscall.
function change(name, [first, second, options]) {
  const paired = ['rename', 'copyFile', 'cp', 'link', 'symlink'].includes(name);
  const path = (file) => (typeof file === 'string' ? resolve(file) : undefined);
  const remove = ['unlink', 'rm', 'rmdir'].includes(name);
  return {
    from: remove || name === 'rename' ? path(first) : undefined,
    to: remove ? undefined : path(paired ? second : first),
    data: name === 'writeFile' ? second : undefined,
    exclusive:
      name === 'link' ||
      (name === 'copyFile' && options & fs.constants.COPYFILE_EXCL) ||
      (name === 'writeFile' && options?.flag?.includes('x')),
  };
}

export function observe({ before, after }) {
  for (const name of ['rename', 'copyFile', 'cp', 'link', 'symlink', 'writeFile', 'unlink', 'rm', 'rmdir']) {
    const sync = fs[`${name}Sync`];
    fs[`${name}Sync`] = (...args) => {
      const event = change(name, args);
      before?.(event);
      const result = sync(...args);
      after(event);
      return result;
    };
    const asyncWrite = fs.promises[name];
    fs.promises[name] = async (...args) => {
      const event = change(name, args);
      before?.(event);
      const result = await asyncWrite(...args);
      after(event);
      return result;
    };
  }
  syncBuiltinESMExports();
}
