import { div } from "gpui-kit";
import { SPEECH } from "../../../theme/frame-kinds.js";
import { frameInsets, frameOf } from "../frames.js";
import { frameSkin, gameLayers } from "../../style-kit.js";
import { TAG_INSETS } from "../utils/tag-fit.js";
import { FILL, INK } from "../../../theme/window-skin.js";

const WEAK_ROLES = new Set(["species", "model", "project"]);

export function tagInsets(skin) {
  if (skin === null) return TAG_INSETS;
  return frameInsets(skin.id, skin.family);
}

export function tagInk(skin, role) {
  if (skin === null || skin.family !== SPEECH) return INK[role];
  const { ink, muted } = frameSkin(skin.id);
  if (WEAK_ROLES.has(role)) return muted;
  return ink;
}

export function tagFill(skin) {
  if (skin.family === SPEECH) return frameOf(skin.id, SPEECH).fill;
  return FILL;
}

export function framedTag(skin, width, height) {
  const layers = gameLayers({
    frame: skin.id,
    family: skin.family,
    color: tagFill(skin),
    width,
    height,
  });
  return div()
    .absolute()
    .left(0)
    .top(0)
    .w(width)
    .h(height)
    .child(layers.fill)
    .children(layers.frame);
}
