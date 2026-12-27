import {
  BUBBLE_BORDER,
  BUBBLE_PAD_X,
  BUBBLE_PAD_Y,
  CLASSIC_METRICS,
  bubbleSize,
  wrapText,
} from "../../../shared/ui/frames/utils/tag-fit.js";
import { TAIL_REACH, TAIL_ROWS } from "../../../shared/ui/frames/components/speech.js";
import { TALK_CHARS } from "./talk.js";

export const DIALOG_EDGE = 8;
const DIALOG_GAP = 4;
export const DIALOG_MIN_CHARS = 10;
export const BOX_SHIFT = 32;
const MOUTH = 0.4;
export const SMALL_PANE = { width: 588, height: 420 };
export const PORTRAIT_CAP = { width: 0.45, height: 0.6 };
const PORTRAIT_UNIT = 2;
const CHROME = (BUBBLE_PAD_X + BUBBLE_BORDER) * 2;
const MIN_LINE = "m".repeat(DIALOG_MIN_CHARS);

export function clipLines(lines, max) {
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  kept[max - 1] = `${kept[max - 1].slice(0, -1).trimEnd()}…`;
  return kept;
}

export function boxLeft(portraitWidth) {
  return portraitWidth + DIALOG_GAP + TAIL_REACH;
}

function charsIn(room, metrics) {
  return Math.max(
    DIALOG_MIN_CHARS,
    Math.min(TALK_CHARS, Math.floor((room - CHROME) / metrics.charW))
  );
}

export function portraitSize([width, height], view, top) {
  if (view.width >= SMALL_PANE.width && view.height >= SMALL_PANE.height) return [width, height];
  const room = Math.max(1, view.height - top);
  const fit = Math.min(
    1,
    (view.width * PORTRAIT_CAP.width) / width,
    (room * PORTRAIT_CAP.height) / height
  );
  if (fit === 1) return [width, height];
  const steps = Math.floor(fit * PORTRAIT_UNIT);
  const scale = steps >= 1 ? steps / PORTRAIT_UNIT : fit;
  return [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))];
}

export function placeDialog({
  text,
  view,
  top,
  portrait,
  left: origin = 0,
  metrics = CLASSIC_METRICS,
}) {
  const [width, height] = portraitSize(portrait, view, top);
  const floor = top + DIALOG_EDGE;
  const bottom = view.height - DIALOG_EDGE;
  const portraitTop = Math.max(top, view.height - height);
  const stacked = view.width - boxLeft(width) - DIALOG_EDGE < bubbleSize([MIN_LINE], metrics).width;
  const left = stacked ? DIALOG_EDGE : boxLeft(width);
  const room = Math.max(0, view.width - left - DIALOG_EDGE);
  const ceiling = stacked ? portraitTop - DIALOG_GAP : bottom;
  const fit = Math.max(
    1,
    Math.floor((ceiling - floor - (BUBBLE_PAD_Y + BUBBLE_BORDER) * 2) / metrics.bubbleLineH)
  );
  const lines = clipLines(wrapText(text, charsIn(room, metrics)), fit);
  const size = bubbleSize(lines, metrics);
  const mouth = portraitTop + height * MOUTH;
  const boxTop = Math.max(
    floor,
    stacked ? ceiling - size.height : Math.min(mouth - size.height / 2, ceiling - size.height)
  );
  const inset = TAIL_ROWS[0] / 2;
  return {
    lines,
    stacked,
    portrait: { left: origin, top: portraitTop, width, height },
    box: {
      left: origin + left,
      top: boxTop,
      width: Math.min(size.width, room),
      height: size.height,
      tail: stacked
        ? null
        : Math.min(Math.max(mouth - boxTop, inset), Math.max(inset, size.height - inset)),
    },
  };
}
