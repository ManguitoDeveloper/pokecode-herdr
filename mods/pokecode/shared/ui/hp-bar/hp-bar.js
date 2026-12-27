import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { MOTION } from "../../theme/tokens.js";
import { pulsing } from "../pulse.js";
import {
  BAR_PX,
  CLOSE_PIECE,
  DIM_ALPHA,
  STRIP_COPIES,
  TEXT,
  countText,
  fillPct,
  piecePath,
  pixelDigits,
  pixelLine,
  plateTheme,
  toneStrip,
} from "./hp-bar.model.js";

const piece = (name) => image(piecePath(name));

function strips(name, height) {
  return h_flex()
    .absolute()
    .left(0)
    .top(0)
    .w(BAR_PX.layer)
    .h(height)
    .children(
      Array.from({ length: STRIP_COPIES }, () => piece(name).w(BAR_PX.strip).h(height).flex_none())
    );
}

function fillClip(name, height, percent, pulse) {
  return div()
    .absolute()
    .left(0)
    .top(0)
    .h(height)
    .overflow_hidden()
    .w(`${percent}%`)
    .when(percent > 0, (el) => el.min_w(BAR_PX.minFill))
    .when(pulse !== null, (el) =>
      pulsing(el, { from: pulse[0], to: pulse[1], period: MOTION.pulseMs })
    )
    .child(strips(name, height));
}

function trackLayer({ left, right, top, height, empty, fill, ratio, pulse = null }) {
  return div()
    .absolute()
    .left(left)
    .right(right)
    .top(top)
    .h(height)
    .overflow_hidden()
    .child(strips(empty, height))
    .child(fillClip(fill, height, fillPct(ratio), pulse));
}

function frame(height, min, dim) {
  return div()
    .relative()
    .w_full()
    .h(height)
    .flex_none()
    .min_w(min)
    .when(dim, (el) => el.opacity(DIM_ALPHA));
}

function capped(capName, height, options) {
  const { cap } = BAR_PX;
  return frame(height, BAR_PX.trackMin, options.dim === true)
    .child(piece(capName).absolute().left(0).top(0).w(cap).h(height))
    .child(trackLayer({ left: cap, right: cap, top: 0, height, ...options }))
    .child(piece(capName).absolute().right(0).top(0).w(cap).h(height));
}

export function hpTrack({ ratio, tone = "green", dim = false, pulse = null }) {
  return capped("hp-cap", BAR_PX.track, {
    dim,
    empty: "hp-empty",
    fill: toneStrip(tone),
    ratio,
    pulse,
  });
}

export function expTrack({ ratio }) {
  return capped("exp-cap", BAR_PX.exp, { empty: "exp-empty", fill: "exp-fill", ratio });
}

export function usagePlate({ mode, ratio, tone = "green", dim = false }) {
  const { plate, plateLeft, plateRight, track, trackTop } = BAR_PX;
  const theme = plateTheme(mode);
  return frame(plate, BAR_PX.plateMin, dim)
    .child(piece(`plate-${theme}-left-usage`).absolute().left(0).top(0).w(plateLeft).h(plate))
    .child(
      div()
        .absolute()
        .left(plateLeft)
        .right(plateRight)
        .top(0)
        .h(plate)
        .overflow_hidden()
        .child(strips(`plate-${theme}-mid`, plate))
    )
    .child(piece(`plate-${theme}-right`).absolute().right(0).top(0).w(plateRight).h(plate))
    .child(
      trackLayer({
        left: plateLeft,
        right: plateRight,
        top: trackTop,
        height: track,
        empty: "hp-empty",
        fill: toneStrip(tone),
        ratio,
      })
    );
}

export function pixelNumber(text) {
  const { cells, width } = pixelDigits(text);
  return div()
    .relative()
    .w(width)
    .h(BAR_PX.digit)
    .flex_none()
    .children(
      cells.map((cell) =>
        piece(cell.piece).absolute().left(cell.left).top(0).w(BAR_PX.digit).h(BAR_PX.digit)
      )
    );
}

export function pixelText(text, options) {
  const { cells, width, height } = pixelLine(text, options);
  return div()
    .relative()
    .w(width)
    .h(height)
    .flex_none()
    .children(
      cells.map((cell) =>
        piece(cell.piece).absolute().left(cell.left).top(0).w(cell.width).h(height)
      )
    );
}

export function closeMark() {
  return piece(CLOSE_PIECE).w(TEXT.close).h(TEXT.close).flex_none();
}

export function readout(text, inset = 0) {
  return h_flex()
    .w_full()
    .flex_none()
    .justify_end()
    .mt(BAR_PX.readoutGap)
    .pr(inset)
    .child(pixelNumber(text));
}

export function usageBlock({ hp, mode }) {
  const block = v_flex()
    .w_full()
    .flex_none()
    .child(usagePlate({ mode, ratio: hp.ratio, tone: hp.tone, dim: hp.dim }));
  return block.when(hp.text !== null, (el) => el.child(readout(hp.text, BAR_PX.plateRight)));
}

export function expBlock({ ratio, done, total }) {
  return v_flex()
    .w_full()
    .flex_none()
    .accessibility_label(`${done} of ${total} done`)
    .child(expTrack({ ratio }))
    .child(readout(countText(done, total)));
}
