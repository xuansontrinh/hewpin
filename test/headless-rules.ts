import { readRepoFile } from './helpers.js';

const page = readRepoFile('docs/headless-launch.md');
export const launch = (role: string) => page.split(`\n### ${role}\n`)[1]!.split(/\n##+ /)[0]!;

/** The text that starts each headless role. */
export const HEADLESS = {
  tester: launch('tester'),
  implementer: launch('implementer'),
  reviewer: launch('reviewer'),
};

/** The docs page writes the state tool's path quoted and unquoted; both become HEWPIN. */
const rulesOf = (text: string) =>
  [
    ...text
      .replaceAll(`"'$HEWPIN'"`, '"HEWPIN"')
      .replaceAll('$HEWPIN', 'HEWPIN')
      .matchAll(/Bash\((node "?HEWPIN"? [^)]*)\)/g),
  ].map((m) => m[1]!);

// https://code.claude.com/docs/en/permissions (a `:*` or ` *` ending allows the command followed by anything)
export const allows = (rules: string[], command: string) =>
  rules.some((rule) => {
    const prefix = /^(.*?)(?::\*| \*)$/.exec(rule)?.[1];
    return prefix === undefined ? command === rule : command === prefix || command.startsWith(`${prefix} `);
  });

/** The ones of `commands` that `text` allows with the path quoted and unquoted, and those it allows in neither form. */
export function sorted(text: string, commands: string[]): { allowed: string[]; denied: string[] } {
  const rules = rulesOf(text);
  const forms = (command: string) => [`node "HEWPIN" ${command}`, `node HEWPIN ${command}`];
  return {
    allowed: commands.filter((c) => forms(c).every((form) => allows(rules, form))),
    denied: commands.filter((c) => !forms(c).some((form) => allows(rules, form))),
  };
}
