import { div } from "gpui-kit";
import { SPEECH } from "../../../theme/frame-kinds.js";
import { frameInsets } from "../frames.js";
import { boxSkin, boxTokens, gameLayers, inkTokens, isGame, stylePanel } from "../../style-kit.js";
import {
  BLEED,
  DEFAULT_SKIN,
  EDGE_LONG,
  FRAME,
  FRAME_PAD_X,
  FRAME_PAD_Y,
  FRAME_REACH,
} from "../../../theme/window-skin.js";
import { skinImage } from "./skin-image.js";

const FLAT = { width: EDGE_LONG, height: FRAME };
const TALL = { width: FRAME, height: EDGE_LONG };
const CORNER = { width: FRAME, height: FRAME };
const LOW = { width: FRAME, height: FRAME + FRAME_REACH };
const INSET = FRAME - BLEED;
const LOW_INSET = FRAME + FRAME_REACH - BLEED;
const SIDES = ["left", "right", "top", "bottom"];
const CLASSIC_ROOM = Object.freeze({ left: FRAME, top: FRAME, right: FRAME, bottom: FRAME });

export const SKIN_PIECES = Object.freeze([
  { piece: "t", at: { left: INSET, right: INSET, top: 0 }, size: { height: FRAME }, native: FLAT },
  {
    piece: "b",
    at: { left: INSET, right: INSET, bottom: 0 },
    size: { height: FRAME },
    native: FLAT,
  },
  {
    piece: "l",
    at: { left: 0, top: INSET, bottom: LOW_INSET },
    size: { width: FRAME },
    native: TALL,
  },
  {
    piece: "r",
    at: { right: 0, top: INSET, bottom: LOW_INSET },
    size: { width: FRAME },
    native: TALL,
  },
  { piece: "tl", at: { left: 0, top: 0 }, size: CORNER, native: CORNER },
  { piece: "tr", at: { right: 0, top: 0 }, size: CORNER, native: CORNER },
  { piece: "bl", at: { left: 0, bottom: 0 }, size: LOW, native: LOW },
  { piece: "br", at: { right: 0, bottom: 0 }, size: LOW, native: LOW },
]);

function anchored(spot) {
  const placed = SIDES.reduce(
    (el, side) => (spot.at[side] === undefined ? el : el[side](spot.at[side])),
    div().absolute().overflow_hidden()
  );
  const sized = spot.size.width === undefined ? placed : placed.w(spot.size.width);
  return spot.size.height === undefined ? sized : sized.h(spot.size.height);
}

function classicFrame(folder, paint) {
  const fill = div()
    .absolute()
    .left(INSET)
    .top(INSET)
    .right(INSET)
    .bottom(INSET)
    .bg(paint.t.skinFill);
  const pieces = SKIN_PIECES.map((spot) => anchored(spot).child(skinImage(folder, spot)));
  return [fill, ...pieces];
}

export function boxLayers(paint, folder) {
  const skin = boxSkin(paint.frames.box);
  if (skin === null) return { layers: classicFrame(folder, paint), room: CLASSIC_ROOM, paint };
  const { fill, frame } = gameLayers({ frame: skin.id, color: skin.fill, family: SPEECH });
  return {
    layers: [fill, ...frame],
    room: frameInsets(skin.id, SPEECH),
    paint: { ...paint, t: boxTokens(paint.t, skin) },
  };
}

export function boxPaint(paint) {
  if (!isGame(paint.style)) return paint;
  return { ...paint, t: inkTokens(boxTokens(paint.t, boxSkin(paint.frames.box))) };
}

export function boxPanel(el, paint, options, folder = DEFAULT_SKIN) {
  if (!isGame(paint.style)) return stylePanel(el, paint, options);
  const { layers, room } = boxLayers(paint, folder);
  return el
    .relative()
    .overflow_hidden()
    .pl(room.left + FRAME_PAD_X)
    .pt(room.top + FRAME_PAD_Y)
    .pr(room.right + FRAME_PAD_X)
    .pb(room.bottom + FRAME_PAD_Y)
    .children(layers);
}
