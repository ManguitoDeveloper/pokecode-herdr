import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { uiPath } from "../assets/assets.js";
import { resolveFrames } from "../theme/frame-kinds.js";
import { DEFAULT_LOOK, MOTION, SIZES, TYPE, chromeOf, tokens } from "../theme/tokens.js";
import { drift } from "./pulse.js";

const CURSOR_TRAVEL = MOTION.cursorSteps - 1;
const CURSOR_LOOP = { from: 0, to: CURSOR_TRAVEL, period: MOTION.cursorMs };
const PAD_X = 12;
const BAND_GAP = 8;
const FOOTER_GAP = 14;
const FOOTER_PAD_Y = 6;
const CHIP_PAD = 5;
const CHIP_GAP = 4;
const LABEL_GAP = 6;
const HEADER_LABEL = TYPE.small.hint;

export const CURSOR_SLOT = SIZES.cursor.width + CURSOR_TRAVEL;

function first(list) {
  return list?.[0] ?? null;
}

function fontsOf(look, chrome) {
  const fonts = look.fonts ?? {
    pixel: first(chrome?.fonts?.pixel),
    small: first(chrome?.fonts?.small),
    body: first(chrome?.fonts?.body),
    mono: first(chrome?.fonts?.mono),
  };
  return { ...fonts, small: fonts.small ?? fonts.pixel };
}

export function paintOf(look = {}) {
  const chrome = chromeOf();
  const mode = look.mode ?? chrome?.mode ?? "dark";
  const t = tokens(mode);
  if (!t) return null;
  return {
    mode,
    t,
    fonts: fontsOf(look, chrome),
    style: look.style ?? chrome?.style ?? DEFAULT_LOOK.style,
    frame: look.frame ?? chrome?.frame ?? DEFAULT_LOOK.frame,
    frames: resolveFrames(chrome?.frames, look.frames),
    reduceMotion: look.reduceMotion ?? chrome?.reduceMotion === true,
  };
}

export function inFont(el, family) {
  return el.when(typeof family === "string", (node) => node.font_family(family));
}

export function glyph(name, [width, height], color) {
  return svg(uiPath("glyphs", `${name}.svg`))
    .flex_none()
    .w(width)
    .h(height)
    .text_color(color);
}

function keysText(keys, paint) {
  return inFont(div(), paint.fonts.mono)
    .text_size(TYPE.mono.chip)
    .text_color(paint.t.t2)
    .whitespace_nowrap()
    .child(keys.join(""));
}

function labelText(label, family, size, paint) {
  return inFont(div(), family)
    .text_size(size)
    .text_color(paint.t.t3)
    .whitespace_nowrap()
    .child(label);
}

function chip(paint) {
  return h_flex()
    .flex_none()
    .h(SIZES.hintChip)
    .min_w(SIZES.hintChip)
    .px(CHIP_PAD)
    .gap(CHIP_GAP)
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.hint)
    .bg(paint.t.raise2);
}

function headerHint(entry, paint) {
  return chip(paint)
    .child(keysText(entry.keys, paint))
    .when(Boolean(entry.label), (el) =>
      el.child(labelText(entry.label, paint.fonts.small, HEADER_LABEL, paint))
    );
}

function footerHint(entry, paint) {
  return h_flex()
    .flex_none()
    .items_center()
    .gap(LABEL_GAP)
    .child(chip(paint).child(keysText(entry.keys, paint)))
    .child(labelText(entry.label, paint.fonts.pixel, TYPE.pixel.footer, paint));
}

export function headerBand({
  title,
  hints = [],
  right = null,
  look,
  round = 0,
  paint = paintOf(look),
}) {
  if (!paint) return div();
  return h_flex()
    .w_full()
    .flex_none()
    .h(SIZES.band)
    .px(PAD_X)
    .gap(BAND_GAP)
    .items_center()
    .bg(paint.t.band)
    .when(round > 0, (el) => el.rounded_t(round))
    .border_b(1)
    .border_color(paint.t.hairline)
    .child(
      inFont(div(), paint.fonts.pixel)
        .flex_1()
        .min_w_0()
        .truncate()
        .text_size(TYPE.pixel.band)
        .text_color(paint.t.t1)
        .child(String(title).toUpperCase())
    )
    .when(hints.length > 0, (el) =>
      el.child(
        h_flex()
          .flex_none()
          .gap(CHIP_GAP)
          .items_center()
          .children(hints.map((entry) => headerHint(entry, paint)))
      )
    )
    .when(right !== null, (el) => el.child(right));
}

export function footerHints(entries, look, round = 0, paint = paintOf(look)) {
  if (!paint) return div();
  return h_flex()
    .w_full()
    .flex_none()
    .flex_wrap()
    .min_h(SIZES.band)
    .px(PAD_X)
    .py(FOOTER_PAD_Y)
    .gap_x(FOOTER_GAP)
    .gap_y(CHIP_GAP)
    .items_center()
    .bg(paint.t.band)
    .when(round > 0, (el) => el.rounded_b(round))
    .border_t(1)
    .border_color(paint.t.hairline)
    .children(entries.map((entry) => footerHint(entry, paint)));
}

export function cursor(focused, reduceMotion, look, keyboard = true, paint = paintOf(look)) {
  const slot = div().relative().flex_none().w(CURSOR_SLOT).h(SIZES.cursor.height);
  if (!focused || !paint) return slot;
  const arrow = glyph("cursor-right", [SIZES.cursor.width, SIZES.cursor.height], paint.t.blue)
    .absolute()
    .left(0)
    .top(0);
  return slot.child(
    arrow.when(keyboard, (el) => drift(el, "left", CURSOR_LOOP, { reduced: reduceMotion }))
  );
}
