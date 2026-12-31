import { existsSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { observe } from './migration-io.mjs';

const events = JSON.parse(process.env.MIGRATION_EVENTS);
const error = (code) => Object.assign(new Error(`Injected ${code}`), { code });
let full = false;

function fired() {
  writeSync(2, `Injected ${events.shift().action}\n`);
}

function before({ from, to, data, exclusive }) {
  if (full && to) throw error('ENOSPC');
  const next = events[0];
  if (!next) return;
  if (next.action === 'unsupported') {
    if (exclusive && to?.startsWith(next.path + sep)) {
      writeSync(2, 'Injected unsupported\n');
      throw error('ENOTSUP');
    }
    if (next.originals.includes(from) || next.originals.includes(to)) writeSync(2, 'Touched original\n');
  } else if (next.action === 'save' && [from, to].includes(resolve(next.path))) {
    fired();
    // Editors often publish a new file rather than modifying the inode the CLI read.
    const temp = next.path + '.editor';
    writeFileSync(temp, next.contents);
    renameSync(temp, next.path);
  } else if (
    (next.action === 'short write' && data?.toString() === next.contents) ||
    (['partial', 'full'].includes(next.action) && to === resolve(next.path))
  ) {
    fired();
    // An atomic publish can fail but cannot leave a prefix like a direct write can.
    if (data !== undefined) writeFileSync(to, data.slice(0, 5));
    full = next.action === 'full';
    throw error(full ? 'ENOSPC' : 'EIO');
  }
}

function after({ from, to }) {
  const next = events[0];
  if (!next?.path) return;
  const restoring = next.restoring || next.action === 'kill during restore';
  const target = resolve(next.path);
  if (next.action === 'occupy' && from === target) {
    fired();
    writeFileSync(target, next.contents, { flag: 'wx' });
    return;
  }
  if (to !== target && !(restoring && from === target)) return;
  switch (next.action) {
    case 'edit':
      fired();
      writeFileSync(target, next.contents);
      break;
    case 'fail':
      fired();
      throw error('EIO');
    case 'kill':
    case 'kill during restore':
    case 'interrupt':
      fired();
      process.kill(process.pid, next.action === 'interrupt' ? 'SIGINT' : 'SIGKILL');
      break;
    case 'pause': {
      fired();
      const deadline = Date.now() + 10000;
      const wait = new Int32Array(new SharedArrayBuffer(4));
      while (!existsSync(next.release)) {
        if (Date.now() > deadline) throw new Error('Second CLI did not finish');
        Atomics.wait(wait, 0, 0, 10);
      }
    }
  }
}

observe({ before, after });
