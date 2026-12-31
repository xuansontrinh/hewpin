import { observe } from './migration-io.mjs';

const { LIVE, DISPLACED, STOP } = process.env;
let moved = false;
observe({
  after({ from, to }) {
    if (from === LIVE && to?.endsWith(DISPLACED)) moved = true;
    if (moved && (STOP === 'rename' || to === LIVE)) process.exit(83);
  },
});
