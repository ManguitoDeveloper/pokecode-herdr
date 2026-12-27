import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { uiPath } from "../../assets/assets.js";
import { DEFAULT_UI_FRAME, FAMILY_FRAMES, SPEECH, WINDOWSKIN } from "../../theme/frame-kinds.js";

export const FRAME_DIR = uiPath("windowskin", "frames");
export const SPEECH_DIR = uiPath("windowskin", "speech");
export const FRAME_CORNER = 8;
export const FRAME_LONG = 640;
export const FRAME_SMALL = 640;
export const FRAME_LARGE = 3200;

const DIR_BY_FAMILY = { [WINDOWSKIN]: FRAME_DIR, [SPEECH]: SPEECH_DIR };
export const NO_INSETS = Object.freeze({ left: 0, top: 0, right: 0, bottom: 0 });
const CORNERS = [
  ["tl", { left: 0, top: 0 }],
  ["tr", { right: 0, top: 0 }],
  ["bl", { left: 0, bottom: 0 }],
  ["br", { right: 0, bottom: 0 }],
];

export function frameOf(id, family = WINDOWSKIN) {
  const frames = FAMILY_FRAMES[family];
  return (
    frames.find((frame) => frame.id === id) ??
    frames.find((frame) => frame.id === DEFAULT_UI_FRAME) ??
    frames[0]
  );
}

export function frameInsets(id, family = WINDOWSKIN) {
  const { edge } = frameOf(id, family);
  return { left: edge.left, top: edge.top, right: edge.right, bottom: edge.bottom };
}

export function nextFrame(id, step) {
  const frames = FAMILY_FRAMES[WINDOWSKIN];
  const at = frames.findIndex((frame) => frame.id === frameOf(id).id);
  return frames[(at + step + frames.length) % frames.length].id;
}

export function frameFile(id, piece, family = WINDOWSKIN) {
  return `${DIR_BY_FAMILY[family]}/${id}/${piece}.png`;
}

export function cornersOf(frame) {
  const fallback = [FRAME_CORNER, FRAME_CORNER];
  const corner = frame.corner ?? {};
  const [tl, tr, bl, br] = ["tl", "tr", "bl", "br"].map((name) => corner[name] ?? fallback);
  return {
    tl: { w: tl[0], h: tl[1] },
    tr: { w: tr[0], h: tr[1] },
    bl: { w: bl[0], h: bl[1] },
    br: { w: br[0], h: br[1] },
  };
}

function placed(at) {
  return Object.entries(at).reduce(
    (el, [side, value]) => el[side](value),
    div().absolute().overflow_hidden()
  );
}

function copiesFor(span) {
  return Math.max(1, Math.ceil(span / FRAME_LONG));
}

function runOf(span, build) {
  return Array.from({ length: copiesFor(span) }, build);
}

function cornerPiece(id, family, [piece, at], sizes) {
  const size = sizes[piece];
  return placed(at)
    .w(size.w)
    .h(size.h)
    .child(
      image(frameFile(id, piece, family))
        .w(size.w)
        .h(size.h)
        .flex_none()
    );
}

function across(id, family, piece, thick, span, at, room) {
  const strip = h_flex()
    .flex_none()
    .children(
      runOf(span, () =>
        image(frameFile(id, piece, family))
          .w(FRAME_LONG)
          .h(thick)
          .flex_none()
      )
    );
  return placed({ ...at, left: room.left.w, right: room.right.w })
    .h(thick)
    .child(strip);
}

function down(id, family, piece, thick, span, at, room) {
  const strip = v_flex()
    .flex_none()
    .children(
      runOf(span, () =>
        image(frameFile(id, piece, family))
          .w(thick)
          .h(FRAME_LONG)
          .flex_none()
      )
    );
  return placed({ ...at, top: room.top.h, bottom: room.bottom.h })
    .w(thick)
    .child(strip);
}

export function frameLayers(
  id,
  { width = FRAME_LARGE, height = FRAME_LARGE, family = WINDOWSKIN } = {}
) {
  const frame = frameOf(id, family);
  const { edge } = frame;
  const sizes = cornersOf(frame);
  return [
    across(id, family, "t", edge.top, width, { top: 0 }, { left: sizes.tl, right: sizes.tr }),
    across(id, family, "b", edge.bottom, width, { bottom: 0 }, { left: sizes.bl, right: sizes.br }),
    down(id, family, "l", edge.left, height, { left: 0 }, { top: sizes.tl, bottom: sizes.bl }),
    down(id, family, "r", edge.right, height, { right: 0 }, { top: sizes.tr, bottom: sizes.br }),
    ...CORNERS.map((corner) => cornerPiece(id, family, corner, sizes)),
  ];
}

function paintOf(id, color, family) {
  if (family !== SPEECH) return color;
  return frameOf(id, family).fill;
}

export function frameFill(id, color, family = WINDOWSKIN) {
  const { left, top, right, bottom } = frameInsets(id, family);
  return div()
    .absolute()
    .left(left)
    .top(top)
    .right(right)
    .bottom(bottom)
    .bg(paintOf(id, color, family));
}
