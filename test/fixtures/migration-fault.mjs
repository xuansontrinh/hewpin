import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { observe } from './migration-io.mjs';

const { MIGRATION_FAULT: fault, MIGRATION_TASK: task } = process.env;
const oldTask = join('.loopwright', task);
const newTask = resolve('.hewpin', task);
const settings = '.claude/settings.json';
const original = fs.readFileSync(settings, 'utf8');
let fired = false;

// A real edit of the published task belongs to the user and must survive rollback.
if (fault === 'corruption') {
  const corrupt = (path, data) => {
    if (fired || typeof path !== 'string' || resolve(path) !== newTask) return data;
    fired = true;
    fs.writeSync(2, 'Injected corruption\n');
    return data.slice(0, 5);
  };
  const read = fs.readFileSync;
  const readAsync = fs.promises.readFile;
  fs.readFileSync = (path, ...args) => corrupt(path, read(path, ...args));
  fs.promises.readFile = async (path, ...args) => corrupt(path, await readAsync(path, ...args));
}

function afterWrite() {
  if (fired || fault === 'corruption') return;
  if (fs.existsSync(oldTask) && fs.existsSync(settings) && fs.readFileSync(settings, 'utf8') === original) return;
  fired = true;
  fs.writeSync(2, `Injected ${fault}\n`);
  if (fault === 'interruption') process.exit(83);
  throw Object.assign(new Error('I/O error'), { code: 'EIO' });
}

observe({ after: afterWrite });
