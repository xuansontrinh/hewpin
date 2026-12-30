import { vi } from 'vitest';
import { tempDir } from './hooks/conversation-fixtures.js';
import { startPi, type PiSession } from './hooks/fake-pi.js';
import { makeRepo } from './hooks/helpers.js';

export const WINDOW = 272_000;

/** What a process pi starts now inherits. */
export function inherited() {
  const value = process.env['HEWPIN_PI_CONVERSATION'];
  return value === undefined ? undefined : JSON.parse(value);
}

export function holds(pi: PiSession, tokens: number | null): void {
  const percent = tokens === null ? null : (tokens / WINDOW) * 100;
  pi.usage = { tokens, contextWindow: WINDOW, percent };
}

interface Start {
  repo?: string;
  home?: string;
  entry?: string;
  /** What pi inherits of the variables it and Hewpin read; the rest is unset. */
  env?: NodeJS.ProcessEnv;
}

export async function conversationPi({ repo = makeRepo(), home = tempDir(), entry, env = {} }: Start = {}) {
  for (const name of ['HEWPIN_PI_CONVERSATION', 'PI_CODING_AGENT_DIR', 'HEWPIN_HOOKS', 'HEWPIN_PI'])
    vi.stubEnv(name, env[name]);
  const pi = await startPi(repo, { entry, home });
  pi.model = { provider: 'openai', id: 'gpt-6-luna', contextWindow: WINDOW };
  return pi;
}
