import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { observe } from './migration-io.mjs';

const { AFTER_WRITE, EDITS } = process.env;
let fired = false;
function edit(path) {
  if (fired || path !== AFTER_WRITE) return;
  fired = true;
  for (const [file, text] of JSON.parse(EDITS)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

observe({ before: ({ from }) => edit(from), after: ({ to }) => edit(to) });
