import { parseColor, toHex } from "./theme.js";

const MIN_CONTRAST = 4.5;
const CARD_DARKEN = 0.5;
const TINT_STEPS = [0.18, 0.12, 0.07];
const PALE_STEPS = [0.6, 0.8, 0.95];
const DARK_STEPS = [0.5, 0.65, 0.8];
const WHITE = toHex({ r: 255, g: 255, b: 255, a: 1 });
const BLACK = toHex({ r: 0, g: 0, b: 0, a: 1 });

const channel = (value) => {
  const unit = value / 255;
  if (unit <= 0.03928) return unit / 12.92;
  return ((unit + 0.055) / 1.055) ** 2.4;
};

function luminance(color) {
  const { r, g, b } = parseColor(color) ?? { r: 0, g: 0, b: 0 };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/**
 * @public
 * @param {string} first
 * @param {string} second
 */
export function contrast(first, second) {
  const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

/**
 * @public
 * @param {string} from
 * @param {string} to
 * @param {number} amount
 */
export function mixColor(from, to, amount) {
  const [a, b] = [parseColor(from), parseColor(to)];
  const blend = (x, y) => x + (y - x) * amount;
  return toHex({ r: blend(a.r, b.r), g: blend(a.g, b.g), b: blend(a.b, b.b), a: 1 });
}

/** @param {{ ink: string }} record */
export function codeCard(record) {
  return mixColor(record.ink, BLACK, CARD_DARKEN);
}

/**
 * @param {string} color
 * @param {string} background
 */
export function readable(color, background) {
  if (parseColor(color) === null) return color;
  const pole = [WHITE, BLACK].sort((a, b) => contrast(b, background) - contrast(a, background))[0];
  for (let amount = 0; amount <= 1; amount += 0.1) {
    const mixed = mixColor(color, pole, amount);
    if (contrast(mixed, background) >= MIN_CONTRAST) return mixed;
  }
  return pole;
}

/**
 * @param {{ ink: string, paper: string }} record
 * @param {string} link
 */
export function linkBand(record, link) {
  const tinted = TINT_STEPS.map((amount) => mixColor(record.paper, record.ink, amount));
  const pale = PALE_STEPS.map((amount) => mixColor(record.paper, WHITE, amount));
  const dark = DARK_STEPS.map((amount) => mixColor(record.ink, BLACK, amount));
  const options = [...tinted, ...pale, ...dark];
  const found = options.find((option) => contrast(link, option) >= MIN_CONTRAST);
  if (found !== undefined) return found;
  return options.sort((a, b) => contrast(link, b) - contrast(link, a))[0];
}
