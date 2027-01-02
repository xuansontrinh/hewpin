// The report `hewpin.mjs instructions` prints: the instruction files each tool loads from the repository when a session
// starts, the docs they link, and candidates to look at. It only reads.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { MAX_BUFFER, realpathResolve } from './lib.mjs';

const LIMITS_KIB = { claude: [16], codex: [16, 32], pi: [16] };
const IMPORT_HOPS = 4;
/** An entry longer than 60 characters: it is listed at every place, so its text is cut. */
const LONG_ENTRY = /^(.{60}).+$/u;
const FRONTMATTER = /^\uFEFF?---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;
const CODE_SPAN = /(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g;
const SHELL = /^(?:bash|sh|shell|zsh|console)\b/;
// https://code.claude.com/docs/en/memory (Choose where to put CLAUDE.md files)
const PERSONAL = 'CLAUDE.local.md';
// `run` and a file name directly after the package manager start a file, as in `bun setup.ts`; other words can be packages.
const PACKAGE_COMMAND =
  /(?:^|\s)(?:npm|pnpm|yarn|bun|deno|pip3?|pipx|uv|poetry|conda)\s+(?!\s|run(?:-script)?\s|\S+\.\w+(?:\s|$))/;

const inside = (folder, path) => {
  const rel = relative(folder, path);
  return !/^\.\.(?:[\\/]|$)/.test(rel) && !isAbsolute(rel);
};

const pathFrom = (root, path) => relative(root, path).split(sep).join('/');

/**
 * The file at `path`, or undefined when there is none, it is personal or it lies outside the repository. Behind a
 * symlink, `path` is the name a tool loads and `source` the file to edit.
 */
function fileAt(root, path) {
  if (basename(path) === PERSONAL || !existsSync(path) || !statSync(path).isFile()) return undefined;
  const source = pathFrom(realpathResolve(root), realpathResolve(path));
  if (!inside(root, resolve(root, source)) || basename(source) === PERSONAL) return undefined;
  const content = readFileSync(path);
  const text = content.toString('utf8').replace(/\r\n/g, '\n');
  return { path: pathFrom(root, path), source, folder: dirname(path), bytes: content.length, text };
}

const present = (root, paths) => paths.map((path) => fileAt(root, join(root, path))).filter(Boolean);

function markdownIn(root, folder) {
  if (!existsSync(join(root, folder))) return [];
  const names = readdirSync(join(root, folder), { recursive: true }).filter((name) => name.endsWith('.md'));
  return present(
    root,
    names.sort().map((name) => join(folder, name)),
  );
}

/** The lines of a Markdown text; `lang` is set inside a code block. Frontmatter, comments and fences are blank. */
function linesOf(text) {
  const blank = (part) => part.replace(/[^\n]/g, '');
  let open;
  return text
    .replace(FRONTMATTER, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .split('\n')
    .map((line, i) => {
      const [, fence, info] = /^[\s>]*(`{3,}|~{3,})([^`]*)$/.exec(line) ?? [];
      const closes = open && fence?.startsWith(open.fence) && !info.trim();
      const opens = !open && fence;
      if (opens) open = { fence, lang: info.trim() };
      if (closes) open = undefined;
      return { number: i + 1, text: opens || closes ? '' : line, lang: opens ? undefined : open?.lang };
    });
}

const withoutCode = ({ text, lang }) => (lang === undefined ? text.replace(CODE_SPAN, '``') : '');

/** Whether git ignores `path`, also when nothing is there: a build or a tool creates it. */
const isIgnored = (root, path) => spawnSync('git', ['check-ignore', '-q', '--', path], { cwd: root }).status === 0;

/** The files Claude Code loads, and its imports that do not exist. Without a file extension, a word is a mention or a package. */
// https://code.claude.com/docs/en/memory (Import additional files, Organize rules, When Claude Code reads AGENTS.md)
function claudeFiles(root) {
  const main = present(root, ['CLAUDE.md', '.claude/CLAUDE.md']);
  const rules = markdownIn(root, '.claude/rules').filter(
    ({ text }) => !/^paths:/m.test(FRONTMATTER.exec(text)?.[1] ?? ''),
  );
  const files = new Map();
  const missing = [];
  // A personal file disables the fallback even though we never read its contents.
  const personal = join(root, PERSONAL);
  const useAgents = !main.length && !(existsSync(personal) && statSync(personal).isFile());
  let found = [...(useAgents ? present(root, ['AGENTS.md', '.claude/AGENTS.md']) : main), ...rules];
  for (let hop = 0; hop <= IMPORT_HOPS; hop++) {
    const imported = [];
    for (const file of found) {
      if (files.has(file.source)) continue;
      files.set(file.source, file);
      for (const line of linesOf(file.text))
        for (const [, written] of withoutCode(line).matchAll(/(?:^|\s)@((?:\\ |[^\s\\])+)/g)) {
          const text = written.replace(/\\ /g, ' ').replace(/#.*|[.,;:!?)]+$/, '');
          const path = resolve(file.folder, text);
          if (!text || text.startsWith('~') || !inside(root, path)) continue;
          if (existsSync(path)) imported.push(fileAt(root, path));
          else if (/\.[a-z]\w*$/i.test(text) && !isIgnored(root, path))
            missing.push({ kind: 'missing path', file: file.source, line: line.number, text });
        }
    }
    found = imported.filter(Boolean);
  }
  return { files: [...files.values()], missing };
}

/** Skip quoted phrases, comments, redirect targets and packages to install. Keep quoted file names. */
const argumentsIn = (code) =>
  code
    .replace(/"[^"]*"|'[^']*'/g, (quoted) => (/\s/.test(quoted) ? '' : quoted))
    .replace(/(?:^|\s)#.*$/, '')
    .split(/[;&|<>()]+/)
    .map((command) => command.trim().replace(/^(?:(?:\$|sudo|npx|\w+=\S*|-\S+)\s+)+/, ''))
    .filter((command) => /^[\w./-]+\s/.test(command) && !PACKAGE_COMMAND.test(command))
    .flatMap((command) => command.split(/\s+/).slice(1))
    .map(unquote);

const unquote = (word) => word.replace(/^(["'])([^"']+)\1$/, '$2');

/**
 * The links and the paths in code that a line of `file` holds; `path` is absolute. In code, a word without a slash is a
 * file name when it stands alone or is an argument, and one of the repository's `paths` has its extension. A path in code
 * exists when any folder holds it; one with spaces in it counts only when it exists.
 */
function referencesIn(root, paths, file, line) {
  const links = [
    ...withoutCode(line).matchAll(
      /\]\(\s*(?:<([^>]+)>|([^)\s]+))|^\s*\[(?!\^)[^\]]+\]:\s*(?:<([^>]+)>|(\S+))\s*(?:["'(].*)?$/g,
    ),
  ]
    .map(([, ...forms]) => forms.find(Boolean))
    .filter((target) => !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target))
    .map((target) => target.replace(/[#?].*$/, ''))
    .filter(Boolean)
    .map((text) => {
      const path = join(text.startsWith('/') ? root : file.folder, decoded(text));
      return { line: line.number, text, path, exists: existsSync(path) };
    });
  const code =
    line.lang === undefined
      ? Array.from(line.text.matchAll(CODE_SPAN), ([, , span]) => span.trim())
      : SHELL.test(line.lang)
        ? [line.text]
        : [];
  const bare = (word) => word.replace(/#.*$|(?::\d+(?:-\d+)?)+$/, '');
  const isFileName = (word) =>
    /^[\w.-]+$/.test(word) && extname(word) && paths.some((path) => extname(path) === extname(word));
  const isPresent = (text) => existsSync(join(root, text)) || isHeld(root, paths, text);
  const named = code
    .flatMap((span) => {
      const whole = bare(span).trim();
      if (/\s/.test(whole) && isPresent(whole)) return [whole];
      // The name after npm run belongs to package.json even when it looks like a file.
      // Keep arguments after the name: `npm run lint -- setup.js` does name a file.
      let command = span;
      for (const { name, start } of npmRuns(span).reverse()) {
        // A quote on the name may close the whole command, as in `sh -c "npm run build"`.
        const masked = name.replace(/[^"']+/g, 'script');
        command = command.slice(0, start) + masked + command.slice(start + name.length);
      }
      return [
        ...command
          .split(/\s+/)
          .map(unquote)
          .map(bare)
          .filter((word) => !(/^s\/[^/]*\/[^/]*\/\w*$/.test(word) && /\bsed\s/.test(command)))
          .filter((word) => word.includes('/') && isPath(root, word)),
        ...[span, ...argumentsIn(command)].map(bare).filter(isFileName),
      ];
    })
    .map((text) => ({ line: line.number, text, path: join(root, text), exists: isPresent(text), inCode: true }));
  return [...links, ...named].filter(({ path }) => inside(root, path));
}

function decoded(target) {
  try {
    return decodeURIComponent(target);
  } catch {
    return target; // a `%` that is part of the name
  }
}

/** Whether a word with a slash in it is a path of this repository, not a branch, a package, a placeholder or an address. */
const isPath = (root, word) =>
  !/^[-/@]|[<>$%:;|&()'"\\=!^~…]|\.\.\.|\{[^,}]*\}/.test(word) &&
  (/(?:\.[a-z{*][^/.]*|\/)$/i.test(word) || existsSync(join(root, word.split('/')[0])));

/** Whether any folder of the repository holds the file, the folder or a match of the pattern that `text` names. */
function isHeld(root, paths, text) {
  const wanted = posix.normalize(text).replace(/\/$/, '');
  if (paths.some((path) => `/${path}/`.includes(`/${wanted}/`))) return true;
  if (!/[*?{[]/.test(text)) return false;
  // `**` skips folders whose name starts with a dot, such as .github, so the dot is replaced on both sides.
  const undotted = (path) => path.replace(/(^|\/)\./g, '$1\0');
  const pattern = undotted(`**/${wanted}/**`);
  return (
    paths.some((path) => posix.matchesGlob(undotted(`${path}/`), pattern)) || globSync(text, { cwd: root }).length > 0
  );
}

/** The scripts of the top folder's package.json, or undefined when there is none to read. */
function npmScripts(root) {
  const [manifest] = present(root, ['package.json']);
  if (!manifest) return undefined;
  try {
    const content = JSON.parse(manifest.text);
    if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('it holds no object');
    // https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#scripts
    const { scripts = {} } = content;
    if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts)) throw new Error('scripts must be an object');
    return scripts;
  } catch (err) {
    process.stderr.write(`hewpin: package.json cannot be read, so npm scripts are not checked (${err.message})\n`);
    return undefined;
  }
}

// https://docs.npmjs.com/cli/v11/commands/npm-run/ (Synopsis and Workspaces support)
// Bound each command by the next one so its workspace flags stay with it.
function npmRuns(text) {
  const runs = [...text.matchAll(/\bnpm\s+run(?:-script)?\s+/g)];
  const scripts = [];
  for (const [i, run] of runs.entries()) {
    const start = run.index + run[0].length;
    const rest = text.slice(start, runs[i + 1]?.index).split(/[`&|;]|\s--(?=\s|$)/, 1)[0];
    const elsewhere = /(?:^|\s)(?:-w|-C|--workspaces?|--prefix)(?=\s|=|$)/.test(rest);
    // A workspace or prefix option takes the next word as its value.
    const words = rest.matchAll(/\S+/g);
    for (const word of words) {
      if (/^(?:-w|-C|--workspace|--prefix)$/.test(word[0])) words.next();
      else if (!word[0].startsWith('-')) {
        scripts.push({ name: word[0], start: start + word.index, elsewhere });
        break;
      }
    }
  }
  return scripts;
}

function missingScripts(line, scripts) {
  const missing = [];
  const commands = npmRuns(line.text);
  if (!commands.length) return [];
  const prose = line.lang === undefined ? line.text.replace(CODE_SPAN, (span) => ' '.repeat(span.length)) : '';
  for (const { name, start, elsewhere } of commands) {
    if (elsewhere) continue;
    // In prose, "after npm run the tests" uses run as a verb. Keep literal commands in code.
    if (/^(?:a|an|the)\s+\w/.test(prose.slice(start))) continue;
    const script = /^["']/.test(name) ? unquote(name.replace(/[.,:)\]]+$/, '')) : name.replace(/[.,:)"'\]]+$/, '');
    if (/^[\w:./-]+$/.test(script) && !Object.hasOwn(scripts, script)) missing.push(script);
  }
  return missing;
}

/** The list items and paragraphs of a file, each as its words without the list marker. */
function entriesIn(lines) {
  const entries = [];
  let entry;
  for (const { number, text, lang } of lines) {
    if (lang !== undefined || /^\s*(?:$|#{1,6}\s|\||([-*_])(?:\s*\1){2,}\s*$)/.test(text)) {
      entry = undefined;
      continue;
    }
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(text)?.[1];
    if (item !== undefined || !entry) entries.push((entry = { line: number, words: [] }));
    entry.words.push(...(item ?? text).split(/\s+/).filter(Boolean));
  }
  // An import, a lone HTML tag and a line that introduces a list say nothing twice.
  return entries
    .map(({ line, words }) => ({ line, text: words.join(' ') }))
    .filter(({ text }) => !/^(?:@\S+|<[^>]*>|.*:|)$/.test(text));
}

/** The paths of the repository's files, without those git ignores. */
const repositoryPaths = (root) =>
  execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER,
  })
    .split('\0')
    .filter((path) => path && existsSync(join(root, path)));

const distinct = (files) => [...new Map(files.map((file) => [file.source, file])).values()];

export function instructionsReport(root) {
  const { files: claude, missing } = claudeFiles(root);
  const loaded = {
    claude,
    // https://developers.openai.com/codex/guides/agents-md (How Codex discovers guidance)
    codex: present(root, ['AGENTS.override.md', 'AGENTS.md']).slice(0, 1),
    // https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/configuration.md (Agent directory, Context files)
    pi: present(root, ['AGENTS.override.md', 'AGENTS.md', 'AGENTS.MD', 'CLAUDE.md', 'CLAUDE.MD']).slice(0, 1),
  };
  const atStart = distinct(Object.values(loaded).flat());
  const paths = repositoryPaths(root);
  const referencesOf = (file) => linesOf(file.text).flatMap((line) => referencesIn(root, paths, file, line));
  const linked = distinct(
    atStart
      .flatMap(referencesOf)
      .map(({ path }) => /\.mdx?$/.test(path) && fileAt(root, path))
      .filter((doc) => doc && !atStart.some(({ source }) => source === doc.source)),
  );

  const scripts = npmScripts(root);
  const candidates = [...missing];
  const copies = new Map();
  for (const file of [...atStart, ...linked]) {
    const add = (kind, line, text) => candidates.push({ kind, file: file.source, line, text });
    for (const { line, text, path, exists, inCode } of referencesOf(file))
      if (!exists && !(inCode && isIgnored(root, path))) add('missing path', line, text);
    const lines = linesOf(file.text);
    if (scripts)
      for (const line of lines)
        for (const script of missingScripts(line, scripts)) add('missing npm script', line.number, script);
    for (const { line, text } of entriesIn(lines)) copies.set(text, [...(copies.get(text) ?? []), { file, line }]);
  }
  for (const [text, found] of copies) {
    // The same line of two files with identical content is one place.
    const places = new Set(found.map(({ file, line }) => `${line} ${file.text}`));
    if (places.size > 1) {
      const start = text.replace(LONG_ENTRY, '$1…');
      candidates.push(
        ...found.map(({ file, line }) => ({ kind: 'repeated entry', file: file.source, line, text: start })),
      );
    }
  }

  const sized = ({ path, bytes }) => ({ path, bytes });
  return {
    tools: Object.fromEntries(
      Object.entries(loaded).map(([tool, files]) => {
        const total = files.reduce((sum, { bytes }) => sum + bytes, 0);
        const limitsPassed = LIMITS_KIB[tool].filter((kib) => total > kib * 1024).map((kib) => `${kib} KiB`);
        return [tool, { files: files.map(sized), total, limitsPassed }];
      }),
    ),
    linkedDocs: linked.map(sized),
    // One line can name the same thing twice.
    candidates: [...new Map(candidates.map((found) => [JSON.stringify(found), found])).values()],
  };
}
