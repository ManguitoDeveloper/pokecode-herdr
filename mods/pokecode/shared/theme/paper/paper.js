import { PAPERS } from "./paper.data.js";

export const CHAR_WIDTH = 0.6;
const FALLBACK_FONT = "Pixelify Sans";
const SHEET_WIDTH = 256;
const PAPER_MARGIN = 8;
const ZOOMS = [3, 2];
const DEVICE_SCALE = 2;
const STRIP_PITCHES = 24;
const INDENT_STEP = 1.5;
export const QUOTE_STEP = 0.75;
export const MARKER_COLUMN = 1.5;

const FILL_MIX = 0.85;
const TEXT_RATIO = 0.75;
const RULE_CLEARANCE = 2;
const DIAGRAM_BLEED = 0.5;
const FONT_METRICS = {
  "Power Green": { ascent: 1.083, descent: 0.25 },
  "Power Green Small": { ascent: 1.222, descent: 0.222 },
  "Pixelify Sans": { ascent: 0.92, descent: 0.28 },
};
const HEADING_SCALE = { 1: 1.5, 2: 1.3, 3: 1.15 };

/** @param {{ pixel: string | null, small: string | null }} fonts */
export function paperFonts(fonts) {
  const body = fonts.pixel ?? FALLBACK_FONT;
  return { body, small: fonts.small ?? body };
}

/** @param {string} id */
export function paperOf(id) {
  return PAPERS.find((paper) => paper.id === id) ?? null;
}

/** @param {number} width */
export function pickZoom(width) {
  return ZOOMS.find((zoom) => SHEET_WIDTH * zoom + PAPER_MARGIN * 2 <= width) ?? null;
}

/**
 * @public
 * @param {{ scales: number[] }} paper
 * @param {number} zoom
 */
export function pieceScale(paper, zoom) {
  const wanted = zoom * DEVICE_SCALE;
  const sorted = [...paper.scales].sort((a, b) => a - b);
  return sorted.find((scale) => scale >= wanted) ?? sorted[sorted.length - 1];
}

const textSpan = (paper) => paper.text.right - paper.text.left;
const bleedOf = (paper) =>
  Math.min(paper.text.left, SHEET_WIDTH - paper.text.right) * DIAGRAM_BLEED;

/**
 * @param {typeof PAPERS[number]} paper
 * @param {number} zoom
 */
export function paperGeometry(paper, zoom) {
  const pitch = paper.pitch * zoom;
  const steps = paper.step / paper.pitch;
  return {
    zoom,
    pitch,
    steps,
    stripPitches: steps * Math.ceil(STRIP_PITCHES / steps),
    width: SHEET_WIDTH * zoom,
    textLeft: paper.text.left * zoom,
    textWidth: (paper.text.right - paper.text.left) * zoom,
    top: paper.top * zoom,
    bottom: paper.bottom * zoom,
    wide: (textSpan(paper) + bleedOf(paper) * 2) * zoom,
    fontSize: Math.round(pitch * TEXT_RATIO),
    scale: pieceScale(paper, zoom),
  };
}

/**
 * @param {{ font: string, size: number, lineHeight: number, zoom: number }} line
 */
export function baselineShift({ font, size, lineHeight, zoom }) {
  const { ascent, descent } = FONT_METRICS[font] ?? FONT_METRICS[FALLBACK_FONT];
  const baseline = (lineHeight - (ascent + descent) * size) / 2 + ascent * size;
  return Math.round(lineHeight - zoom * RULE_CLEARANCE - baseline);
}

/**
 * @param {{ pitch: number, fontSize: number }} geometry
 * @param {number} level
 */
export function headingFont(geometry, level) {
  const scale = HEADING_SCALE[level] ?? 1;
  return Math.round(geometry.fontSize * scale);
}

/**
 * @param {{ indent: number, quote: number, marker: string | null }} block
 * @param {number} pitch
 */
export function blockInset(block, pitch) {
  return Math.round(block.indent * INDENT_STEP * pitch + block.quote * QUOTE_STEP * pitch);
}

/**
 * @param {{ indent: number, quote: number, marker: string | null }} block
 * @param {{ pitch: number, textWidth: number }} geometry
 */
export function blockWidth(block, geometry) {
  let width = geometry.textWidth - blockInset(block, geometry.pitch);
  if (block.marker !== null) width -= Math.round(MARKER_COLUMN * geometry.pitch);
  return Math.max(geometry.pitch, width);
}

/**
 * @param {typeof PAPERS[number]} paper
 * @param {number} zoom
 */
export function overlayBox(paper, zoom) {
  if (paper.overlay === null) return null;
  const { x, y, width, height } = paper.overlay;
  return { x: x * zoom, y: y * zoom, width: width * zoom, height: height * zoom };
}

/**
 * @param {{ y: number, height: number } | null} box
 * @param {number} rowTop
 * @param {number} rowHeight
 */
export function overlayMeets(box, rowTop, rowHeight) {
  if (box === null) return false;
  return box.y < rowTop + rowHeight && box.y + box.height > rowTop;
}

/**
 * @param {number} natural
 * @param {number} total
 * @param {number} steps
 */
export function bandPitches(natural, total, steps) {
  return Math.ceil(Math.max(natural, total) / steps) * steps;
}

/**
 * @public
 * @param {string} paper
 */
export function diagramFill(paper) {
  const channels = [1, 3, 5].map((at) => parseInt(paper.slice(at, at + 2), 16));
  return `#${channels
    .map((value) =>
      Math.round(value + (255 - value) * FILL_MIX)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
}

/** @param {typeof PAPERS[number]} paper */
export function paperDiagramTheme(paper) {
  return `paper:${paper.ink}:${diagramFill(paper.paper)}:${paper.ink}`;
}
