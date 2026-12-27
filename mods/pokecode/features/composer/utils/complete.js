const SPACE = /\s/;
const LEAD_BY_KIND = { slash: "/", file: "@" };

function mention(path) {
  if (SPACE.test(path)) return `@"${path}"`;
  return `@${path}`;
}

const slashInsert = (command) => ({ insert: `/${command.name}`, spaced: true });

const fileInsert = (entry) => ({
  insert: mention(entry.path),
  spaced: entry.folder !== true || SPACE.test(entry.path),
});

const INSERT_BY_KIND = { slash: slashInsert, file: fileInsert };

function slashMatch(command, needle) {
  if (command.name.toLowerCase().startsWith(needle)) return command.name;
  return command.aliases.find((alias) => alias.toLowerCase().startsWith(needle)) ?? null;
}

function fileMatch(entry, needle) {
  if (entry.path.toLowerCase().startsWith(needle)) return entry.path;
  return null;
}

const MATCH_BY_KIND = { slash: slashMatch, file: fileMatch };

export function rowInsert(kind, source) {
  return INSERT_BY_KIND[kind](source);
}

export function candidatesOf(kind, items, query) {
  const needle = query.toLowerCase();
  const seen = new Set();
  const found = [];
  for (const item of items) {
    const match = MATCH_BY_KIND[kind](item, needle);
    if (match === null) continue;
    const next = INSERT_BY_KIND[kind](item);
    if (seen.has(next.insert)) continue;
    seen.add(next.insert);
    found.push({ match, ...next });
  }
  return found;
}

export function commonPrefix(texts) {
  let prefix = texts[0] ?? "";
  for (const text of texts) {
    let at = 0;
    while (at < prefix.length && text[at] === prefix[at]) at += 1;
    prefix = prefix.slice(0, at);
  }
  return prefix;
}

export function completion(kind, items, query) {
  const found = candidatesOf(kind, items, query);
  if (found.length === 0) return null;
  if (found.length === 1) return { insert: found[0].insert, spaced: found[0].spaced };
  const shared = commonPrefix(found.map((entry) => entry.match)).split(SPACE)[0];
  if (shared.length <= query.length) return { insert: null, spaced: false };
  return { insert: `${LEAD_BY_KIND[kind]}${shared}`, spaced: false };
}

export function spliceToken(text, span, insert, spaced) {
  const next = text[span.to] ?? "";
  const blank = SPACE.test(next);
  const gap = spaced && !blank ? " " : "";
  const skip = spaced && blank ? 1 : 0;
  return {
    text: `${text.slice(0, span.from)}${insert}${gap}${text.slice(span.to)}`,
    caret: span.from + insert.length + gap.length + skip,
  };
}
