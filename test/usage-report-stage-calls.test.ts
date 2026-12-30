import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mod: any = await import(pathToFileURL(join(root, 'scripts', 'usage-report.mjs')).href);

function bash(command: string) {
  return {
    id: 'x',
    model: 'claude-opus-5-5',
    input: 0,
    cacheWrite: 0,
    cacheRead: 0,
    output: 0,
    tools: [{ name: 'Bash', command }],
  };
}

const stages = (commands: string[]) => mod.splitByStage(commands.map(bash)).map((p: any) => p.stage);

describe('usage report stage calls', () => {
  it('splits at a stage call made through a shell variable', () => {
    expect(stages(['git status', 'L=/h/.config/hewpin/hooks/hewpin.mjs && node $L stage test >/dev/null'])).toEqual([
      '(before first stage)',
      'test',
    ]);
    expect(stages(['node ${HEWPIN} stage build'])).toEqual(['build']);
    expect(stages(['node "$HEWPIN" stage test', 'node "${HEWPIN}" stage build'])).toEqual(['test', 'build']);
    expect(stages(["node '$HEWPIN' stage done"])).toEqual(['(before first stage)']);
  });

  it.each(['hewpin.mjs', 'lw.mjs'])('splits at quoted and bare paths to %s in saved transcripts', (script) => {
    expect(
      stages([
        `node "/my hooks/${script}" stage test`,
        `node '/my hooks/${script}' stage build`,
        `node /x/${script} stage done`,
      ]),
    ).toEqual(['test', 'build', 'done']);
    expect(stages([`node /x/other-${script} stage review`])).toEqual(['(before first stage)']);
  });

  it('does not split at text that only quotes a stage call', () => {
    expect(stages(['git status', "python3 - <<'EOF'\nuse `hewpin.mjs\\\" stage test` before the slice\nEOF"])).toEqual([
      '(before first stage)',
    ]);
  });
});
