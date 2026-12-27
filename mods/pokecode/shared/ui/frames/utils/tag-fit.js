import { FRAME, FRAME_PAD_X, FRAME_PAD_Y } from "../../../theme/window-skin.js";

export const CLASSIC_METRICS = Object.freeze({
  charW: 6.2,
  tagLineH: 12,
  bubbleLineH: 12,
  text: 10,
});
export const POWER_METRICS = Object.freeze({ charW: 6, tagLineH: 14, bubbleLineH: 14, text: 12 });
export const TAG_INSETS = Object.freeze({ left: FRAME, top: FRAME, right: FRAME, bottom: FRAME });
export const TAG_PAD = 2 * (FRAME + FRAME_PAD_X);
export const TAG_BOX_PAD = 2 * (FRAME + FRAME_PAD_Y);
export const TAG_GAP = 4;
export const TAG_MAX_WIDTH = 168;
const TAG_EDGE = 4;
export const BUBBLE_CHARS = 24;
export const BUBBLE_BORDER = 2;
export const BUBBLE_PAD_X = 6;
export const BUBBLE_PAD_Y = 4;
const BUBBLE_TAIL = 6;
export const BUBBLE_GAP = BUBBLE_TAIL + 2;
const NO_LIFT = { above: 0, below: 0 };
export const BUBBLE_TAIL_INSET = 14;

function padWidth(insets) {
  return insets.left + insets.right + 2 * FRAME_PAD_X;
}

function padHeight(insets) {
  return insets.top + insets.bottom + 2 * FRAME_PAD_Y;
}

export function tagWidth(chars, metrics = CLASSIC_METRICS, insets = TAG_INSETS) {
  return Math.ceil(chars * metrics.charW + padWidth(insets));
}

export function tagChars(metrics = CLASSIC_METRICS, insets = TAG_INSETS) {
  return Math.floor((TAG_MAX_WIDTH - padWidth(insets)) / metrics.charW);
}

export function tagHeight(lines, metrics = CLASSIC_METRICS, insets = TAG_INSETS) {
  return lines * metrics.tagLineH + padHeight(insets);
}

export function wrapText(text, perLine = BUBBLE_CHARS) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const pieces = word.match(new RegExp(`.{1,${perLine}}`, "gu")) ?? [];
    for (const piece of pieces) {
      if (line === "") {
        line = piece;
      } else if (line.length + 1 + piece.length <= perLine) {
        line = `${line} ${piece}`;
      } else {
        lines.push(line);
        line = piece;
      }
    }
  }
  if (line !== "") lines.push(line);
  return lines;
}

export function bubbleSize(lines, metrics = CLASSIC_METRICS) {
  const chars = Math.max(0, ...lines.map((line) => line.length));
  return {
    width: Math.ceil(chars * metrics.charW) + (BUBBLE_PAD_X + BUBBLE_BORDER) * 2,
    height: lines.length * metrics.bubbleLineH + (BUBBLE_PAD_Y + BUBBLE_BORDER) * 2,
  };
}

export function viewSpot(point, zoom, offset, anchor) {
  return { x: point.x * zoom + offset.x - anchor[0], y: point.y * zoom + offset.y - anchor[1] };
}

function offscreen(spot, size, view, top, left) {
  return (
    spot.x + size[0] < left || spot.x > view.width || spot.y + size[1] < top || spot.y > view.height
  );
}

function fit({ width, height, gap, lift, spot, size, view, top, left }) {
  if (offscreen(spot, size, view, top, left)) return null;
  const boxWidth = Math.min(width, view.width - left - TAG_EDGE * 2);
  const centre = spot.x + size[0] / 2;
  const viewLeft = Math.min(
    Math.max(centre - boxWidth / 2, left + TAG_EDGE),
    view.width - boxWidth - TAG_EDGE
  );
  const clampX = Math.sign(viewLeft - (centre - boxWidth / 2));
  const above = spot.y - lift.above - height - gap;
  const floor = top + TAG_EDGE;
  const roof = view.height - height - TAG_EDGE;
  const wanted = above < floor ? spot.y + size[1] + lift.below + gap : above;
  const viewTop = Math.max(floor, Math.min(wanted, roof));
  const clampY = Math.sign(viewTop - wanted);
  const tail = Math.min(
    Math.max(centre - viewLeft, BUBBLE_TAIL_INSET),
    Math.max(BUBBLE_TAIL_INSET, boxWidth - BUBBLE_TAIL_INSET)
  );
  return {
    left: viewLeft - spot.x,
    top: viewTop - spot.y,
    width: boxWidth,
    below: viewTop > spot.y,
    clamp: [clampX, clampY],
    tail,
  };
}

export function placeTag({
  chars,
  lines = 1,
  spot,
  size,
  view,
  top,
  left = 0,
  metrics = CLASSIC_METRICS,
  insets = TAG_INSETS,
}) {
  return fit({
    width: tagWidth(chars, metrics, insets),
    height: tagHeight(lines, metrics, insets),
    gap: TAG_GAP,
    lift: NO_LIFT,
    spot,
    size,
    view,
    top,
    left,
  });
}

export function placeBubble({
  lines,
  lift = NO_LIFT,
  spot,
  size,
  view,
  top,
  left = 0,
  metrics = CLASSIC_METRICS,
}) {
  const box = bubbleSize(lines, metrics);
  const place = fit({ ...box, gap: BUBBLE_GAP, lift, spot, size, view, top, left });
  if (!place) return null;
  return { ...place, height: box.height };
}
