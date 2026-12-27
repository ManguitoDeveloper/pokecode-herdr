import { div } from "gpui-kit";
import { snapSize } from "../../utils/pixel-box.js";
import { NO_GAIT, debugRows } from "./debug.model.js";

const FOOT = 4;
const DOT = 2;
const RING = 22;
const RING_BORDER = 2;
const LABEL_TEXT = 9;
const LABEL_PAD = 2;
const LABEL_RISE = 14;

function mark(s, point, size, color) {
  return div()
    .absolute()
    .left(snapSize(point.x, s.zoom) - size / 2)
    .top(snapSize(point.y, s.zoom) - size / 2)
    .w(size)
    .h(size)
    .rounded(size / 2)
    .bg(color);
}

function ring(s, point) {
  return div()
    .absolute()
    .left(snapSize(point.x, s.zoom) - RING / 2)
    .top(snapSize(point.y, s.zoom) - RING / 2)
    .w(RING)
    .h(RING)
    .rounded(RING / 2)
    .border(RING_BORDER)
    .border_color(s.t.blocked);
}

function label(s, row) {
  return div()
    .absolute()
    .left(snapSize(row.foot.x, s.zoom) + FOOT)
    .top(snapSize(row.foot.y, s.zoom) - LABEL_RISE)
    .p(LABEL_PAD)
    .bg(s.t.surface)
    .text_size(LABEL_TEXT)
    .text_color(row.off ? s.t.blocked : s.t.foreground)
    .when(typeof s.fonts?.mono === "string", (el) => el.font_family(s.fonts.mono))
    .child(row.label);
}

function rowEls(s, row) {
  return [
    ...row.dots.map((dot) => mark(s, dot, DOT, s.t.accent)),
    mark(s, row.foot, FOOT, s.t.foreground),
    ...(row.ring ? [ring(s, row.foot)] : []),
    label(s, row),
  ];
}

export function debugLayer(s, stage, watch, gaitOf = NO_GAIT) {
  if (watch === null) return [];
  const ringed = watch.note(s.herd, s.now);
  return debugRows(s, stage, ringed, gaitOf).flatMap((row) => rowEls(s, row));
}
