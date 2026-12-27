import { div } from "gpui-kit";

export const LEVEL_MS = 100;
export const METER_BARS = 160;
export const METER_STEPS = 5;
export const METER_GATE_DB = -50;
export const METER_CEIL_DB = -15;
export const BLOCK_TONES = Object.freeze([
  Object.freeze({ light: "hpGreen", shade: "hpGreenShade" }),
  Object.freeze({ light: "hpGreen", shade: "hpGreenShade" }),
  Object.freeze({ light: "hpGreen", shade: "hpGreenShade" }),
  Object.freeze({ light: "hpYellow", shade: "hpYellowShade" }),
  Object.freeze({ light: "hpRed", shade: "hpRedShade" }),
]);

const BLOCK = 2;
const BLOCK_GAP = 1;
const SHADE_ROW = 1;
const BAR_WIDTH = 3;
const BAR_GAP = 2;
const HEIGHT = METER_STEPS * BLOCK + (METER_STEPS - 1) * BLOCK_GAP;
const STILL_SIZE = 6;
const BASE_OPACITY = 0.45;
const MIN_BARS = 1;

export function quiet() {
  return Array.from({ length: METER_BARS }, () => 0);
}

export function barsFor(width) {
  if (typeof width !== "number" || !(width > 0)) return MIN_BARS;
  const fit = Math.floor((width + BAR_GAP) / (BAR_WIDTH + BAR_GAP));
  return Math.min(METER_BARS, Math.max(MIN_BARS, fit));
}

export function stepOf(db) {
  if (typeof db !== "number" || !(db > METER_GATE_DB)) return 0;
  const span = (db - METER_GATE_DB) / (METER_CEIL_DB - METER_GATE_DB);
  return Math.min(METER_STEPS, Math.max(1, Math.ceil(span * METER_STEPS)));
}

export function pushLevel(levels, step) {
  return [...levels, step].slice(-METER_BARS);
}

function block(tone, paint) {
  return div()
    .flex_none()
    .w(BAR_WIDTH)
    .h(BLOCK)
    .bg(paint.t[tone.light])
    .border_b(SHADE_ROW)
    .border_color(paint.t[tone.shade]);
}

function baseBlock(paint) {
  return div().flex_none().w(BAR_WIDTH).h(BLOCK).bg(paint.t.hpEmptyShade).opacity(BASE_OPACITY);
}

function bar(step, paint) {
  const lit = Array.from({ length: step }, (_, index) =>
    block(BLOCK_TONES[step - 1 - index], paint)
  );
  return div()
    .flex_none()
    .flex()
    .flex_col()
    .justify_end()
    .gap(BLOCK_GAP)
    .w(BAR_WIDTH)
    .h(HEIGHT)
    .children(step === 0 ? [baseBlock(paint)] : lit);
}

function stillBlock(paint) {
  return div().flex_none().w(STILL_SIZE).h(STILL_SIZE).bg(paint.t.hpGreen);
}

export function voiceMeter(levels, paint, bars = levels.length) {
  if (paint.reduceMotion) return stillBlock(paint);
  const shown = levels.slice(-Math.max(MIN_BARS, bars));
  return div()
    .flex_none()
    .flex()
    .items_end()
    .gap(BAR_GAP)
    .h(HEIGHT)
    .children(shown.map((step) => bar(step, paint)));
}
