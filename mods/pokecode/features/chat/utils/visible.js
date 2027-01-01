import { HELD_LINE_CHARS } from "./held-copy.js";

const HIDDEN =
  /(?!\n)[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Variation_Selector}\u2800\u23CE]|(?![ \n])\p{Zs}/gu;
const EMOJI_GLUE =
  /(?<=\p{Emoji})\uFE0F|(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D(?=\p{Extended_Pictographic})/gu;
const STACKED = /(?:(?!\p{Variation_Selector})\p{M}){2,}/gu;
const RIGHT_TO_LEFT =
  /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
const SPACE_RUN = / {8,}/g;
const BLANK = /^[ \t]*\r?$/;
const LETTER = /\p{L}/gu;
const LATIN = /\p{Script=Latin}/u;
const PLACE_MARK = /[./@:\\]/;
const ATOM = /\[U\+[0-9A-F]+\]|[\s\S]/gu;
const WIDE_FROM = 0x2e80;
const SHOWN_ODD = 3;

const codeOf = (char) => `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`;

function coded(text, kept = new Set()) {
  return text
    .replace(HIDDEN, (char, at) => (kept.has(at) ? char : `[${codeOf(char)}]`))
    .replace(STACKED, (run) => [...run].map((mark) => `[${codeOf(mark)}]`).join(""))
    .replace(SPACE_RUN, (run) => `[${run.length} spaces]`);
}

export function visibleProse(text) {
  const value = String(text);
  return coded(value, new Set([...value.matchAll(EMOJI_GLUE)].map((match) => match.index)));
}

const oddOnes = (letters) => [...new Set(letters)].slice(0, SHOWN_ODD).map(codeOf).join(", ");

function flagged(token, lineHasLatin) {
  const letters = token.match(LETTER) ?? [];
  const reversed = [...token].filter((char) => RIGHT_TO_LEFT.test(char));
  if (reversed.length > 0) return `${token}[right-to-left: ${oddOnes(reversed)}]`;
  const foreign = letters.filter((char) => !LATIN.test(char));
  const mixed = letters.length > foreign.length || (lineHasLatin && PLACE_MARK.test(token));
  if (foreign.length > 0 && mixed) return `${token}[mixed alphabets: ${oddOnes(foreign)}]`;
  const lookalike = letters.filter((char) => char.normalize("NFKC") !== char);
  if (lookalike.length > 0) return `${token}[look-alike letters: ${oddOnes(lookalike)}]`;
  return token;
}

function markAlphabets(line) {
  const hasLatin = (line.match(LETTER) ?? []).some((char) => LATIN.test(char));
  return line.replace(/\S+/g, (token) => flagged(token, hasLatin));
}

export const markedInline = (text) =>
  coded(markAlphabets(String(text))).replaceAll("\n", "[U+000A]");

function collapsed(lines) {
  const out = [];
  let blank = 0;
  const flush = () => {
    if (blank === 1) out.push("");
    if (blank > 1) out.push(`[${blank} blank lines]`);
    blank = 0;
  };
  for (const line of lines) {
    if (BLANK.test(line)) {
      blank += 1;
      continue;
    }
    flush();
    out.push(coded(markAlphabets(line)));
  }
  flush();
  return out;
}

export function markedLines(text) {
  const lines = collapsed(String(text).split("\n"));
  return lines.map((line, at) => {
    if (at === lines.length - 1) return line;
    return line === "" ? "⏎" : `${line} ⏎`;
  });
}

function sizeOf(atom) {
  if (atom.length > 2) return atom.length;
  return atom.codePointAt(0) >= WIDE_FROM ? 2 : 1;
}

export function wrapped(line, width = HELD_LINE_CHARS) {
  const rows = [""];
  let used = 0;
  for (const atom of line.match(ATOM) ?? []) {
    const size = sizeOf(atom);
    if (used + size > width && used > 0) {
      rows.push("");
      used = 0;
    }
    rows[rows.length - 1] += atom;
    used += size;
  }
  return rows;
}
