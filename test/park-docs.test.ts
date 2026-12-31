import { describe, expect, it } from 'vitest';
import { readRepoFile } from './helpers.js';

describe('park docs', () => {
  it('README skills table has a /hewpin-park row', () => {
    const row = readRepoFile('README.md')
      .split('\n')
      .find((l) => /^\|\s*`\/hewpin-park`/.test(l));
    expect(row).toBeDefined();
  });

  it('workflow doc has a parking section', () => {
    const w = readRepoFile('docs/workflow.md');
    expect(w).toMatch(/^#{2,3} Parking work you find along the way$/m);
    const sec = w.split(/^#{2,3} Parking work you find along the way$/m)[1]!.split(/^#{2,3} /m)[0]!;
    expect(sec).toContain('/hewpin-park');
  });

  it('installation doc brace list includes park', () => {
    expect(readRepoFile('docs/installation.md')).toMatch(/hewpin-\{[^}]*\bpark\b[^}]*\}/);
  });

  it('enforcement doc mentions park', () => {
    expect(readRepoFile('docs/enforcement.md')).toMatch(/park/i);
  });

  it('dogfood checklist mentions park', () => {
    expect(readRepoFile('docs/dogfood-checklist.md')).toMatch(/hewpin-park|hewpin\.mjs park/);
  });
});
