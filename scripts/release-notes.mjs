export function releaseNotesFor(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  let fence;
  let inComment = false;
  let start;
  let end;
  let hasContent = false;
  for (const [index, line] of lines.entries()) {
    const inEntry = start !== undefined && end === undefined;
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
      continue;
    }
    if (inComment || /^ {0,3}<!--/.test(line)) {
      const rest = (inComment ? `<!--${line}` : line).replace(/^(?:\s*<!--.*?-->)+/s, '').trim();
      inComment = rest.startsWith('<!--');
      if (inEntry && !inComment && rest) hasContent = true;
      continue;
    }
    if (marker && (marker[1].startsWith('~') || !marker[2].includes('`'))) fence = marker[1];
    const heading = !fence && /^ {0,3}(#{1,2})(?:[ \t]+(.*)|$)/.exec(line);
    if (!heading) {
      if (inEntry && line.trim()) hasContent = true;
      continue;
    }
    if (start !== undefined) end ??= index;
    if (heading[1] !== '##' || heading[2]?.trim() !== version) continue;
    if (start !== undefined) throw new Error(`CHANGELOG.md has more than one ## ${version} entry.`);
    start = index + 1;
  }
  if (!hasContent) throw new Error(`CHANGELOG.md needs a nonempty ## ${version} entry.`);
  return lines
    .slice(start, end)
    .join('\n')
    .replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '');
}
