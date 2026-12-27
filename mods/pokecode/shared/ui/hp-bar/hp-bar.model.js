import { uiPath } from "../../assets/assets.js";
import { SIZES } from "../../theme/tokens.js";

const { scale, track, exp, plate, digit, strip, plateLeft, plateRight } = SIZES.hpBar;
const px = (art) => art * scale;

export const STRIP_COPIES = 2;
export const FULL_LEFT = 100;
export const DIM_ALPHA = 0.45;

export const BAR_PX = Object.freeze({
  cap: px(1),
  track: px(track),
  exp: px(exp),
  plate: px(plate),
  plateLeft: px(plateLeft),
  plateRight: px(plateRight),
  trackTop: px(1),
  strip: px(strip),
  layer: px(strip) * STRIP_COPIES,
  digit: px(digit),
  slashAdvance: px(6),
  readoutGap: px(1),
  trackMin: 24,
  plateMin: px(86),
  minFill: px(1),
});

export const TEXT = Object.freeze({ height: 11, space: 3, close: 12, ellipsis: "..." });

const WIDTH_GROUPS = Object.freeze({
  3: "Ii",
  4: "1:;l'(),-.",
  5: "023456789<=?@*+/ABCDEFGHJKLMNOPQRSTUVWXYZabcdefghjkmnopqrstuvwxyz",
  7: "%",
});
export const GLYPH_WIDTH = Object.freeze(
  Object.fromEntries(
    Object.entries(WIDTH_GROUPS).flatMap(([width, chars]) =>
      [...chars].map((char) => [char, Number(width)])
    )
  )
);
const SUBSTITUTES = Object.freeze({
  "\u00b7": "-",
  "\u2013": "-",
  "\u2014": "-",
  "\u2019": "'",
  "\u2026": TEXT.ellipsis,
});

export const FONT_CHARS = Object.freeze(Object.keys(GLYPH_WIDTH));
export const CLOSE_PIECE = "font-close";

export const PIECE_NAMES = Object.freeze([
  "hp-cap",
  "hp-empty",
  "hp-red",
  "hp-yellow",
  "hp-green",
  "hp-blue",
  "exp-cap",
  "exp-fill",
  "exp-empty",
  "plate-black-left-usage",
  "plate-black-mid",
  "plate-black-right",
  "plate-white-left-usage",
  "plate-white-mid",
  "plate-white-right",
  ...Array.from({ length: 10 }, (_, index) => `digit-${index}`),
  "digit-slash",
  CLOSE_PIECE,
  ...FONT_CHARS.map((char) => fontPiece(char)),
]);

const STRIP_BY_TONE = Object.freeze({
  green: "hp-green",
  yellow: "hp-yellow",
  red: "hp-red",
  blue: "hp-blue",
});
const THEME_BY_MODE = Object.freeze({ dark: "black", light: "white" });

export function piecePath(name) {
  return uiPath("hpbar", `${name}-s2@2x.png`);
}

export function toneStrip(tone) {
  return STRIP_BY_TONE[tone] ?? STRIP_BY_TONE.green;
}

export function plateTheme(mode) {
  return THEME_BY_MODE[mode] ?? THEME_BY_MODE.dark;
}

export function fillPct(ratio) {
  if (typeof ratio !== "number" || !Number.isFinite(ratio)) return 0;
  return Math.round(Math.min(1, Math.max(0, ratio)) * 10000) / 100;
}

export function hpTone(ratio) {
  if (ratio > 0.5) return "green";
  if (ratio >= 0.2) return "yellow";
  return "red";
}

export function usageHp(row) {
  const dim = row?.stale === true;
  const pct = row?.pct;
  if (typeof pct !== "number" || !Number.isFinite(pct))
    return { left: null, ratio: 0, tone: "red", dim, text: null };
  const left = FULL_LEFT - Math.round(Math.min(FULL_LEFT, Math.max(0, pct)));
  const ratio = left / FULL_LEFT;
  return { left, ratio, tone: hpTone(ratio), dim, text: `${left}/${FULL_LEFT}` };
}

export function fontPiece(char) {
  return `font-${char.codePointAt(0).toString(16).padStart(2, "0")}`;
}

const trimmed = (glyphs) => {
  const first = glyphs.findIndex((char) => char !== " ");
  if (first === -1) return [];
  return glyphs.slice(first, glyphs.findLastIndex((char) => char !== " ") + 1);
};

function glyphsOf(text) {
  return [...String(text ?? "")].flatMap((char) => {
    if (char === " " || GLYPH_WIDTH[char] !== undefined) return [char];
    if (SUBSTITUTES[char] !== undefined) return glyphsOf(SUBSTITUTES[char]);
    const base = char.normalize("NFD")[0];
    if (base !== char && GLYPH_WIDTH[base] !== undefined) return [base];
    return [];
  });
}

const advanceOf = (char) => (char === " " ? TEXT.space : GLYPH_WIDTH[char]);

const widthOf = (glyphs) => glyphs.reduce((sum, char) => sum + advanceOf(char), 0);

function fitGlyphs(glyphs, room) {
  if (room === null || widthOf(glyphs) <= room) return glyphs;
  const dots = [...TEXT.ellipsis];
  const kept = [...glyphs];
  while (kept.length > 0 && widthOf([...kept, ...dots]) > room) kept.pop();
  while (kept.at(-1) === " ") kept.pop();
  while (dots.length > 0 && widthOf([...kept, ...dots]) > room) dots.pop();
  return [...kept, ...dots];
}

export function pixelLine(text, { scale = 1, maxWidth = null } = {}) {
  const glyphs = fitGlyphs(trimmed(glyphsOf(text)), maxWidth === null ? null : maxWidth / scale);
  const cells = [];
  let left = 0;
  for (const char of glyphs) {
    if (char !== " ")
      cells.push({ piece: fontPiece(char), left: left * scale, width: GLYPH_WIDTH[char] * scale });
    left += advanceOf(char);
  }
  return { cells, width: widthOf(glyphs) * scale, height: TEXT.height * scale };
}

export function pixelDigits(text) {
  const cells = [];
  let left = 0;
  for (const char of String(text ?? "")) {
    if (char === "/") {
      cells.push({ piece: "digit-slash", left });
      left += BAR_PX.slashAdvance;
      continue;
    }
    if (char >= "0" && char <= "9") {
      cells.push({ piece: `digit-${char}`, left });
      left += BAR_PX.digit;
    }
  }
  const last = cells.at(-1);
  const width = last === undefined ? 0 : last.left + BAR_PX.digit;
  return { cells, width };
}

export function countText(done, total) {
  return `${done}/${total}`;
}
