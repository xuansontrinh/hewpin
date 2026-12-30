import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config.js';
import { docSection, tableRows } from './docs-text.js';
import { lines, readRepoFile, runCli } from './helpers.js';
import { MODES, piTarget } from './pi-install-helpers.js';

const installation = readRepoFile('docs/installation.md');
const configuration = readRepoFile('docs/configuration.md');
const enforcement = readRepoFile('docs/enforcement.md');

const PI = /\bpi\b/i;
const WIP = /\bWIP\b|work in progress/i;
const about = (text: string, ...needles: (string | RegExp)[]) => lines(text, PI, ...needles).join('\n');

describe('support page', () => {
  it('marks the installed parts as supported and used on real tasks in the pi column', () => {
    const [header, ...rows] = tableRows(readRepoFile('docs/support.md'));
    const column = header!.indexOf('pi');
    for (const feature of ['Skills install', 'Subagents', 'Hook enforcement', 'Global install'])
      expect(rows.find(([cell]) => cell!.startsWith(feature))![column], feature).toMatch(
        /^Supported, used on real tasks\b/,
      );
  });

  it('names TaskCrew as the tested extension and says what another one has to do', () => {
    const helpers = lines(docSection('docs/support.md', 'pi'), 'TaskCrew').join('\n');
    expect(helpers).toMatch(/tested with/i);
    expect(helpers).toContain('`subagents:capabilities`');
  });
});

describe('installation reference', () => {
  it.each(['.pi/agents', '.pi/extensions/hewpin', '~/.pi/agent/agents', '~/.pi/agent/extensions/hewpin'])(
    'lists %s among the written files',
    (path) => {
      expect(installation).toContain(path);
    },
  );
});

describe('enforcement reference', () => {
  it.each(['locked-test guard', 'stop gate', 'context restore'])(
    'names the %s as a protection pi has',
    (protection) => {
      expect(about(enforcement, new RegExp(protection, 'i'))).not.toBe('');
    },
  );

  it('says a repo install protects a session only in the top folder of a trusted project', () => {
    expect(about(enforcement, /\btrust/i)).toMatch(/top folder/i);
  });

  it('says the helpers of a repo install need an approval unless trust is saved', () => {
    expect(about(enforcement, /\btrust/i, /\bapprov/i)).toMatch(/helper|agent/i);
  });
});

describe('helper models in the configuration reference', () => {
  const settings = [...configuration.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]!));

  it('shows the shipped pi models in the default config', () => {
    expect(settings.find((json) => 'maxFixRounds' in json).models.pi).toEqual(DEFAULT_CONFIG.models.pi);
  });

  it('explains family names, where they are looked up and what happens without a match', () => {
    const entry = about(configuration, 'models.pi');
    expect(entry).toMatch(/newest/i);
    expect(entry).toMatch(/main session's model/i);
  });

  it('has a setup with Claude helpers to copy', () => {
    const claude = { scout: 'opus', tester: 'opus', implementer: 'opus', reviewer: 'fable' };
    expect(settings.map((json) => json.models?.pi)).toContainEqual(claude);
  });

  it('says that picking a model is not tested on Windows', () => {
    expect(about(configuration, 'Windows')).toMatch(/not tested|untested/i);
  });
});

describe('workflow reference', () => {
  it('says how to start the workflow in pi', () => {
    expect(readRepoFile('docs/workflow.md')).toContain('/skill:hewpin-flow');
  });
});

describe('dogfood checklist', () => {
  const run = docSection('docs/dogfood-checklist.md', 'pi');
  const steps = lines(run, /^- \[ \] /);

  it('has a short run of the workflow in the real pi with a real model', () => {
    expect(run).toMatch(/real model/i);
    expect(run).toContain('/skill:hewpin-flow');
    expect(steps.length).toBeGreaterThan(3);
  });

  it.each([
    ['a helper', /helper|subagent/i],
    ['a numbered question', /numbered/i],
    ['a locked test', /locked test/i],
    ['the stop gate', /stop gate/i],
  ])('has a step about %s', (_name, topic) => {
    expect(steps.some((step) => topic.test(step))).toBe(true);
  });
});

describe('command line', () => {
  it('does not call pi work in progress in --help, and still marks Codex', () => {
    const help = runCli(process.cwd(), ['--help']).stdout;
    expect(about(help)).not.toBe('');
    expect(help).toContain('Codex (WIP)');
    expect(about(help.replace('Codex (WIP)', 'Codex'), WIP)).toBe('');
  });

  it.each(MODES)('says after a %s install how to start pi and that the helpers need an extension', (mode) => {
    const out = piTarget(mode).run(['init']);
    const summary = about(out, '/skill:hewpin-flow');
    expect(summary).toMatch(/extension/i);
    expect(about(out, WIP)).toBe('');
  });

  it('says after a repo install that pi has to trust the project', () => {
    expect(about(piTarget('repo').run(['init']), '/skill:hewpin-flow')).toMatch(/\btrust/i);
  });
});
