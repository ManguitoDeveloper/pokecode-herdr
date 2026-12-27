/** @public */
export const MAX_MATCHES = 5000;
const MAX_SEED = 120;

const SPECIALS = /[.*+?^${}()|[\]\\]/g;
const DIGIT_OR_UNDERSCORE = /[0-9_]/;

function isWordChar(char) {
  if (char === undefined) return false;
  return DIGIT_OR_UNDERSCORE.test(char) || char.toLowerCase() !== char.toUpperCase();
}

function boundaryOk(text, start, end, query) {
  if (isWordChar(query[0]) && isWordChar(text[start - 1])) return false;
  if (isWordChar(query[query.length - 1]) && isWordChar(text[end])) return false;
  return true;
}

export function findMatches(text, query, { caseSensitive = false, wholeWord = false } = {}) {
  const found = { matches: [], capped: false };
  if (typeof query !== "string" || query === "") return found;
  const pattern = new RegExp(query.replace(SPECIALS, "\\$&"), caseSensitive ? "g" : "gi");
  let hit = pattern.exec(text);
  while (hit !== null) {
    const start = hit.index;
    const end = start + hit[0].length;
    pattern.lastIndex = start + 1;
    if (!wholeWord || boundaryOk(text, start, end, query)) {
      if (found.matches.length >= MAX_MATCHES) {
        found.capped = true;
        return found;
      }
      found.matches.push({ start, end });
      pattern.lastIndex = end;
    }
    hit = pattern.exec(text);
  }
  return found;
}

function currentIndex(matches, from) {
  if (matches.length === 0) return -1;
  const index = matches.findIndex((match) => match.start >= from);
  if (index < 0) return 0;
  return index;
}

export function replaceAll(text, matches, replacement) {
  let out = "";
  let cursor = 0;
  for (const match of matches) {
    out += text.slice(cursor, match.start) + replacement;
    cursor = match.end;
  }
  return out + text.slice(cursor);
}

export function matchLabel({ query, count, index, capped }) {
  if (query === "") return "";
  if (count === 0) return "No results";
  let suffix = "";
  if (capped) suffix = "+";
  if (index < 0 && count === 1) return "1 result";
  if (index < 0) return `${count}${suffix} results`;
  return `${index + 1} of ${count}${suffix}`;
}

export function seedQuery(text, range) {
  if (range.end <= range.start || range.end - range.start > MAX_SEED) return "";
  const picked = text.slice(range.start, range.end);
  if (picked.includes("\n")) return "";
  return picked;
}

export function matchAt(matches, range) {
  return matches.findIndex((match) => match.start === range.start && match.end === range.end);
}

export function stepFrom(matches, range, direction) {
  if (matches.length === 0) return -1;
  const exact = matchAt(matches, range);
  if (exact >= 0) return (exact + direction + matches.length) % matches.length;
  if (direction > 0) return currentIndex(matches, range.start);
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    if (matches[index].start < range.start) return index;
  }
  return matches.length - 1;
}
