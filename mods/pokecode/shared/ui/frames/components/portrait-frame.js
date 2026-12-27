import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { PORTRAIT, SPEECH, pickedSkin } from "../../../theme/frame-kinds.js";
import { frameInsets, frameOf } from "../frames.js";
import { PORTRAIT_SIZE, sampleTile } from "../../../lib/roster/portraits/portraits.js";
import { GAME, framedBox } from "../../style-kit.js";
import { glassFill } from "../../../theme/tokens.js";

export const SAMPLE_SIZE = 16;

export function portraitSkin(frames) {
  return pickedSkin(frames, PORTRAIT);
}

export function portraitBox(skin, size = PORTRAIT_SIZE) {
  if (skin === null) return { width: size, height: size };
  const { left, top, right, bottom } = frameInsets(skin.id, skin.family);
  return { width: size + left + right, height: size + top + bottom };
}

function fillOf(skin, paint) {
  if (skin.family === SPEECH) return frameOf(skin.id, SPEECH).fill;
  return glassFill(paint.t.glassChat, GAME);
}

export function framedPortrait(skin, art, paint, size = PORTRAIT_SIZE) {
  const box = portraitBox(skin, size);
  const shell = div()
    .relative()
    .flex_none()
    .w(box.width)
    .h(box.height)
    .items_center()
    .justify_center();
  return framedBox(shell, {
    id: skin.id,
    family: skin.family,
    color: fillOf(skin, paint),
    ...box,
  }).child(art);
}

export function artTile(file, size) {
  return image(file).flex_none().w(size).h(size);
}

export function sampleSlot(paint, mode) {
  const skin = portraitSkin(paint.frames);
  if (skin === null)
    return { box: portraitBox(null, SAMPLE_SIZE), view: artTile(sampleTile(mode), SAMPLE_SIZE) };
  return {
    box: portraitBox(skin, SAMPLE_SIZE),
    view: framedPortrait(skin, artTile(sampleTile(mode, true), SAMPLE_SIZE), paint, SAMPLE_SIZE),
  };
}

export function centered(art, size) {
  return h_flex().flex_none().items_center().justify_center().w(size).h(size).child(art);
}
