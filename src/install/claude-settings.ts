import { hookSpecs, type HookSpec } from './hook-wiring.js';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type JsonObject = { [k: string]: Json };

export class SettingsParseError extends Error {
  constructor(message: string, filePath?: string) {
    super(filePath ? `Could not parse ${filePath}: ${message}` : `Could not parse settings: ${message}`);
    this.name = 'SettingsParseError';
  }
}

const isObj = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

function parseObject(text: string, filePath?: string): JsonObject {
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new SettingsParseError(e instanceof Error ? e.message : String(e), filePath);
  }
  if (!isObj(parsed)) throw new SettingsParseError('expected a JSON object at the top level', filePath);
  return parsed;
}

function filterCommand(groups: Json[], spec: HookSpec, command: string, keepFirst: boolean, replacement?: string) {
  let found = false;
  const kept = groups.filter((group) => {
    if (!isObj(group) || group['matcher'] !== spec.matcher || !Array.isArray(group['hooks'])) return true;
    const entries = group['hooks'];
    if (!entries.length) return true;
    group['hooks'] = entries.filter((hook) => {
      if (!isObj(hook) || hook['type'] !== 'command' || hook['command'] !== command) return true;
      const keep = keepFirst && !found;
      if (replacement) hook['command'] = replacement;
      found = true;
      return keep;
    });
    return group['hooks'].length > 0;
  });
  return { kept, found };
}

function hooksOf(obj: JsonObject, filePath?: string): JsonObject | undefined {
  const h = obj['hooks'];
  if (h === undefined) return undefined;
  if (!isObj(h)) throw new SettingsParseError('expected "hooks" to be a JSON object', filePath);
  return h;
}

export function mergeClaudeHooks(
  settingsText: string,
  specs: HookSpec[],
  commandFor: (s: HookSpec) => string,
  filePath?: string,
): string {
  const settings = parseObject(settingsText, filePath);
  const hooks: JsonObject = { ...(hooksOf(settings, filePath) ?? {}) };
  for (const spec of specs) {
    const cur = hooks[spec.event];
    if (cur !== undefined && !Array.isArray(cur)) {
      throw new SettingsParseError(`expected hooks.${spec.event} to be an array`, filePath);
    }
    const command = commandFor(spec);
    const { kept, found } = filterCommand(cur ?? [], spec, command, true);
    if (!found) {
      const group: JsonObject = {};
      if (spec.matcher) group['matcher'] = spec.matcher;
      group['hooks'] = [{ type: 'command', command }];
      kept.push(group);
    }
    hooks[spec.event] = kept;
  }
  return JSON.stringify({ ...settings, hooks }, null, 2) + '\n';
}

export function migrateClaudeHooks(
  text: string,
  file: string,
  old: (s: HookSpec) => string,
  next: (s: HookSpec) => string,
) {
  const settings = parseObject(text, file);
  const hooks = hooksOf(settings, file);
  for (const spec of hookSpecs('claude')) {
    const groups = hooks?.[spec.event];
    const result = Array.isArray(groups) && filterCommand(groups, spec, old(spec), true, next(spec));
    if (!hooks || !result || !result.found)
      throw new Error(`Missing or edited loopwright hook in ${file}: ${spec.script}`);
    hooks[spec.event] = result.kept;
  }
  return JSON.stringify(settings, null, 2) + '\n';
}

export function removeClaudeHooks(
  settingsText: string,
  commandFor: (s: HookSpec) => string,
  filePath?: string,
): string {
  const settings = parseObject(settingsText, filePath);
  const hooksIn = hooksOf(settings, filePath);
  if (!hooksIn) return settingsText;
  const hooks: JsonObject = { ...hooksIn };
  let touched = false;
  for (const spec of hookSpecs('claude')) {
    const groups = hooks[spec.event];
    if (!Array.isArray(groups)) continue;
    const { kept, found } = filterCommand(groups, spec, commandFor(spec), false);
    if (!found) continue;
    touched = true;
    if (kept.length === 0) delete hooks[spec.event];
    else hooks[spec.event] = kept;
  }
  if (!touched) return settingsText;
  const next: JsonObject = { ...settings };
  if (Object.keys(hooks).length === 0) delete next['hooks'];
  else next['hooks'] = hooks;
  return JSON.stringify(next, null, 2) + '\n';
}
