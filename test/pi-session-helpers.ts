import { vi } from 'vitest';
import { startPi } from './hooks/fake-pi.js';

type Answer = Record<string, unknown>;

export const SUPPORTS = { agentExtensions: true };

// An extension that starts helpers tells what it supports like this:
// https://github.com/xuansontrinh/pi-extensions/blob/main/taskcrew/README.md (Require Pi extensions)
export const helperExtension =
  (answer: () => Answer = () => SUPPORTS) =>
  (pi: any) =>
    pi.events.on('subagents:capabilities', (query: any) => query.respond(answer()));

/** A pi session, and what its bash commands see in HEWPIN_PI: they inherit pi's environment. */
export async function piSession(
  cwd: string,
  { agentDir, ...options }: NonNullable<Parameters<typeof startPi>[1]> & { agentDir?: string },
) {
  vi.stubEnv('HEWPIN_PI', undefined);
  // https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/environment-variables.md (Pi Process Configuration)
  vi.stubEnv('PI_CODING_AGENT_DIR', agentDir);
  const pi = await startPi(cwd, options);
  return { pi, seen: () => process.env['HEWPIN_PI'] };
}
