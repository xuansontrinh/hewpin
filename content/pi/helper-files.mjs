// Finds the agent files a helper starts from, as the extension that starts helpers does:
// https://github.com/xuansontrinh/pi-extensions/blob/main/taskcrew/README.md (Agent profiles, Require Pi extensions)
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { invalidUrl, place } from './changed-file.mjs';

const GUARDED_ROLES = ['tester', 'implementer', 'reviewer'];
const FRONTMATTER = /^\uFEFF?---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

/** The text of a file with \n as line ending, empty when it cannot be read: the extension skips such a file. */
function textOf(path) {
  try {
    return statSync(path).isFile() ? readFileSync(path, 'utf8').replaceAll('\r\n', '\n') : '';
  } catch {
    return '';
  }
}

/** The YAML value of the top-level `key`, which may go on in the lines below it, without its comments. */
function valueOf(key, frontmatter) {
  const lines = new RegExp(`^${key}:(?=\\s|$)(.*(?:\\n(?:[ \\t#\\]-].*)?)*)`, 'm').exec(frontmatter)?.[1] ?? '';
  return lines.replace(/(?<=^|[\s[,])("[^"]*"|'[^']*')|(?<=^|\s)#.*/gm, '$1').trim();
}

const unquoted = (text) => text.trim().replace(/^(["'])(.*)\1$/s, '$2');

/** The sources in the value of `extensions`, which is a list in brackets or one item a line. */
function listed(value) {
  const items = value.startsWith('[')
    ? value.slice(1).matchAll(/("[^"]*"|'[^']*'|[^\s,\]][^,\]]*)/g)
    : value.matchAll(/^\s*-\s+(\S.*)$/gm);
  return [...items].map(([, item]) => unquoted(item));
}

/** The agents that the files in `dir` define; a file the extension would skip defines none. */
function agentsIn(dir) {
  const names = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.md')) : [];
  return names.flatMap((file) => {
    const path = join(dir, file);
    const [, frontmatter = ''] = FRONTMATTER.exec(textOf(path)) ?? [];
    const [name, description] = ['name', 'description'].map((key) => unquoted(valueOf(key, frontmatter)));
    return name && description ? [{ name, path, extensions: listed(valueOf('extensions', frontmatter)) }] : [];
  });
}

/** Whether `source` in the agent file at `path` is an installed protection of `role`. */
function protects(source, path, role) {
  if (/^(?!file:)[a-z][a-z+]+:/i.test(source) || invalidUrl(source)) return false;
  const file = place(source, dirname(path));
  return basename(file) === `${role}.js` && basename(dirname(file)) === 'hewpin' && existsSync(file);
}

/** pi's folder for the user's own files, as pi finds it when it runs in `cwd`. */
// https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/environment-variables.md (Pi Process Configuration)
export const agentDir = (cwd) => place(process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi/agent'), cwd);

/** The agent files of helpers that load no protection when pi runs in `cwd`; a helper without a file is named itself. */
export function unprotectedHelpers(cwd) {
  const agents = [join(cwd, '.pi/agents'), join(agentDir(cwd), 'agents')].flatMap(agentsIn);
  return GUARDED_ROLES.flatMap((role) => {
    const name = `hewpin-${role}`;
    const used = agents.find((agent) => agent.name === name);
    if (!used) return [`${name} (no agent file)`];
    return used.extensions.some((source) => protects(source, used.path, role)) ? [] : [used.path];
  });
}
