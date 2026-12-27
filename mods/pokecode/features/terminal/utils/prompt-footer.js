const CLASSIC = /^\s*(?:Enter to (?:select|confirm)|Esc to cancel)\b/;
const CHOOSE = "(?:enter to (?:select|submit|confirm)|space to toggle)";
const MOVES = "(?:↑/↓ to navigate · )?(?:←/→ to switch · )?";
const ASKING = `${MOVES}${CHOOSE}(?: · ctrl\\+g to edit in [^·]+)?`;
const MODERN = new RegExp(
  `^(?:(?:${ASKING} · esc to cancel)|(?:tab to amend · )?esc to cancel|enter to confirm · esc to cancel)$`
);
const BLANK = /^\s*$/;
const SEPARATOR = " · ";
const MAX_WRAPPED = 2;

function modernAt(lines, end) {
  for (let from = Math.max(0, end - MAX_WRAPPED); from <= end; from += 1) {
    const rows = lines.slice(from, end + 1).map((row) => row.trim());
    const text = rows.join(" ");
    if (rows.every((row) => row !== "") && MODERN.test(text))
      return { at: from, text, modern: true };
  }
  return null;
}

function wrappedClassic(lines, from) {
  let at = from;
  for (let wrapped = 0; wrapped < MAX_WRAPPED; wrapped += 1) {
    const above = at - 1;
    if (above < 0 || BLANK.test(lines[above])) return -1;
    if (CLASSIC.test(lines[above])) return lines[above].includes(SEPARATOR) ? above : -1;
    at = above;
  }
  return -1;
}

export function footerOf(lines) {
  const end = lines.findLastIndex((row) => !BLANK.test(row));
  if (end === -1) return null;
  const modern = modernAt(lines, end);
  if (modern !== null) return modern;
  const at = CLASSIC.test(lines[end]) ? end : wrappedClassic(lines, end);
  return at === -1 ? null : { at, text: lines[at], modern: false };
}

export const footerIndex = (lines) => footerOf(lines)?.at ?? -1;
