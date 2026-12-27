import { div, image } from "gpui-kit";
import {
  CLASSIC,
  FOLLOW,
  ISLAND,
  NO_PAPER,
  PAPER,
  PLAIN,
  PORTRAIT,
  SPEECH,
  STATUS,
  TAG,
  TILE,
  WINDOWSKIN,
  familyOfFrame,
  isChoice,
} from "../theme/frame-kinds.js";
import { sampleTile } from "../lib/roster/portraits/portraits.js";
import { glassFill, withAlpha } from "../theme/tokens.js";
import { FILL, frameLayout } from "../theme/window-skin.js";
import {
  FRAME_LARGE,
  NO_INSETS,
  frameFill,
  frameInsets,
  frameLayers,
  frameOf,
} from "./frames/frames.js";
import { paperThumb } from "./paper-preview.js";
import { skinImage } from "./frames/components/skin-image.js";
import { speechSkin } from "./frames/components/speech.js";

export const GAME = "game";
export const PREVIEW = Object.freeze({ width: 44, height: 24 });

const PREVIEW_INSET = 9;
const CLASSIC_SKIN = "working";
const PLAIN_RADIUS = 6;
const WELL_ALPHA = 0.04;
const MUTED_ALPHA = 0.9;
const SELECTED_ALPHA = 0.12;
const HAIRLINE_ALPHA = 0.2;

export function isGame(style) {
  return style === GAME;
}

export function insetsOf(style, frame, family = WINDOWSKIN) {
  if (!isGame(style)) return NO_INSETS;
  return frameInsets(frame, family);
}

export function gameLayers({
  frame,
  color,
  width = FRAME_LARGE,
  height = FRAME_LARGE,
  family = WINDOWSKIN,
}) {
  return {
    fill: frameFill(frame, color, family),
    frame: frameLayers(frame, { width, height, family }),
  };
}

export function framedBox(el, { id, family, color, pad = { x: 0, y: 0 }, width, height }) {
  const room = frameInsets(id, family);
  const layers = gameLayers({ frame: id, family, color, width, height });
  return el
    .overflow_hidden()
    .pl(room.left + pad.x)
    .pt(room.top + pad.y)
    .pr(room.right + pad.x)
    .pb(room.bottom + pad.y)
    .child(layers.fill)
    .children(layers.frame);
}

function layeredPreview(layers) {
  return div()
    .relative()
    .flex_none()
    .w(PREVIEW.width)
    .h(PREVIEW.height)
    .child(layers.fill)
    .children(layers.frame);
}

export function framePreview(frame, paint, color = glassFill(paint.t.glassChat, GAME)) {
  return layeredPreview(gameLayers({ frame, color, width: PREVIEW.width, height: PREVIEW.height }));
}

function speechPreview(id) {
  const { fill } = frameOf(id, SPEECH);
  return layeredPreview(
    gameLayers({
      frame: id,
      color: fill,
      width: PREVIEW.width,
      height: PREVIEW.height,
      family: SPEECH,
    })
  );
}

export function classicBoxLayers(paint, { width, height }) {
  const fill = div()
    .absolute()
    .left(PREVIEW_INSET)
    .top(PREVIEW_INSET)
    .right(PREVIEW_INSET)
    .bottom(PREVIEW_INSET)
    .bg(paint.t.skinFill);
  const pieces = frameLayout(width, height).map((spot) =>
    div()
      .absolute()
      .left(spot.left)
      .top(spot.top)
      .w(spot.width)
      .h(spot.height)
      .overflow_hidden()
      .child(skinImage(CLASSIC_SKIN, spot))
  );
  return [fill, ...pieces];
}

function classicBoxPreview(paint) {
  return div()
    .relative()
    .flex_none()
    .w(PREVIEW.width)
    .h(PREVIEW.height)
    .children(classicBoxLayers(paint, PREVIEW));
}

export function frameSkin(id) {
  const { fill, ink } = frameOf(id, SPEECH);
  return { id, fill, ink, well: withAlpha(ink, WELL_ALPHA), muted: withAlpha(ink, MUTED_ALPHA) };
}

export function boxSkin(id) {
  if (id === CLASSIC || !isChoice("box", id)) return null;
  return frameSkin(id);
}

export function boxTokens(t, skin) {
  if (skin === null) return t;
  return {
    ...t,
    skinFill: skin.fill,
    skinInk: skin.ink,
    skinWell: skin.well,
    skinMuted: skin.muted,
  };
}

export function inkTokens(t) {
  const ink = t.skinInk;
  return {
    ...t,
    t1: ink,
    t2: ink,
    t3: t.skinMuted,
    blue: ink,
    amber: ink,
    band: t.skinWell,
    hover: t.skinWell,
    selected: withAlpha(ink, SELECTED_ALPHA),
    selectedRing: ink,
    raise2: withAlpha(ink, SELECTED_ALPHA),
    hairline: withAlpha(ink, HAIRLINE_ALPHA),
  };
}

function controlTokens(t) {
  const inked = inkTokens(t);
  return {
    ...inked,
    mint: t.skinInk,
    cyan: t.skinMuted,
    raise: t.skinWell,
    ring: inked.hairline,
    keyline: inked.hairline,
    onAccent: t.skinFill,
  };
}

export function skinnedTokens(t, skin) {
  if (skin === null || skin.family !== SPEECH) return t;
  return controlTokens(boxTokens(t, frameSkin(skin.frame)));
}

function classicBubblePreview() {
  return div()
    .flex_none()
    .w(PREVIEW.width)
    .h(PREVIEW.height)
    .child(speechSkin(div().w_full().h_full()));
}

function plainPreview(paint) {
  return div()
    .flex_none()
    .w(PREVIEW.width)
    .h(PREVIEW.height)
    .rounded(PLAIN_RADIUS)
    .border(1)
    .border_color(paint.t.hairline);
}

function followPreview(paint) {
  if (isGame(paint.style)) return framePreview(paint.frame, paint);
  return plainPreview(paint);
}

function tilePreview(paint) {
  return div()
    .flex_none()
    .w(PREVIEW.width)
    .h(PREVIEW.height)
    .flex()
    .items_center()
    .justify_center()
    .child(image(sampleTile(paint.mode)).flex_none().w(PREVIEW.height).h(PREVIEW.height));
}

const PREVIEW_BY_CHOICE = {
  [PORTRAIT]: { [TILE]: (_id, paint) => tilePreview(paint) },
  [ISLAND]: { [FOLLOW]: (_id, paint) => followPreview(paint) },
  [TAG]: { [STATUS]: (_id, paint) => classicBoxPreview(paint) },
  box: { [CLASSIC]: (_id, paint) => classicBoxPreview(paint) },
  mine: { [CLASSIC]: () => classicBubblePreview() },
  answer: { [PLAIN]: (_id, paint) => plainPreview(paint) },
  [PAPER]: { [NO_PAPER]: (_id, paint) => plainPreview(paint) },
};

const FILL_BY_KIND = { [TAG]: FILL };

export function kindPreview(kind, id, paint) {
  const special = PREVIEW_BY_CHOICE[kind.id]?.[id];
  if (special !== undefined) return special(id, paint);
  if (kind.id === PAPER) return paperThumb(id, PREVIEW);
  if (familyOfFrame(id) === SPEECH) return speechPreview(id);
  return framePreview(id, paint, FILL_BY_KIND[kind.id]);
}

export function fillOf(paint, token, veil) {
  if (veil && paint.style === "glass") return glassFill(paint.t[token], "veil");
  return glassFill(paint.t[token], paint.style);
}

export function stylePanel(
  el,
  paint,
  { token, radius, inset = true, veil = false, pad = 0, width, height }
) {
  const color = fillOf(paint, token, veil);
  if (!isGame(paint.style))
    return el.rounded(radius).overflow_hidden().bg(color).border(1).border_color(paint.t.keyline);
  const room = inset ? frameInsets(paint.frame) : NO_INSETS;
  const layers = gameLayers({ frame: paint.frame, color, width, height });
  return el
    .overflow_hidden()
    .pl(room.left + pad)
    .pt(room.top + pad)
    .pr(room.right + pad)
    .pb(room.bottom + pad)
    .child(layers.fill)
    .children(layers.frame);
}
