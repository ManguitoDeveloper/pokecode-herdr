import { image } from "gpui-kit";
import { mascotArt, mascotFile, mascotPicture } from "../../lib/harness/mascot-art.js";
import { SIZES } from "../../theme/tokens.js";
import { mascotClock } from "./controllers/clock.js";
import { normalStatus } from "./mascot.model.js";

const STATE_OF = Object.freeze({
  working: "working",
  blocked: "blocked",
  done: "done",
  idle: "done",
});
const BOX_BY_SCALE = Object.freeze({ 1: "small", 2: "large" });

function stateOf(status) {
  return STATE_OF[normalStatus(status)];
}

function roomOf(art, scale) {
  const [width, height] = art.room;
  const [boxWidth, boxHeight] = art[BOX_BY_SCALE[scale]];
  return {
    width: width * scale,
    height: height * scale,
    left: (boxWidth - width * scale) / 2,
    top: boxHeight - height * scale,
  };
}

function fileOf(mascot, status, scale, reduceMotion) {
  const state = stateOf(status);
  if (reduceMotion) return mascotFile(mascot, `still-${state}-s${scale}@2x.png`);
  const frame = mascotClock.mark(mascot, state);
  return mascotFile(mascot, `frame-${state}-${frame}-s${scale}@2x.png`);
}

/**
 * @param {string | undefined} mascot
 * @param {string} status
 * @param {1 | 2} scale
 * @param {boolean} [reduceMotion]
 */
export function mascotMark(mascot, status, scale, reduceMotion) {
  const { width, height, left, top } = roomOf(mascotArt(mascot), scale);
  return image(fileOf(mascot, status, scale, reduceMotion))
    .absolute()
    .left(left)
    .top(top)
    .w(width)
    .h(height);
}

/**
 * @param {string | undefined} mascot
 * @param {"small" | "large" | "sleep"} kind
 */
export function mascotImage(mascot, kind) {
  const { path, size } = mascotPicture(mascot, kind);
  return image(path).w(size[0]).h(size[1]);
}

/** @param {string} [mascot] */
export function mascotWalk(mascot) {
  const { walk } = mascotArt(mascot);
  const frame = mascotClock.mark(mascot, "walk");
  const [width, height] = walk.frame;
  return image(mascotFile(mascot, `walk-${frame}-${width}x${height}@2x.png`))
    .absolute()
    .left(walk.left[frame])
    .top(SIZES.mascotSlot[1] - height)
    .w(width)
    .h(height);
}
