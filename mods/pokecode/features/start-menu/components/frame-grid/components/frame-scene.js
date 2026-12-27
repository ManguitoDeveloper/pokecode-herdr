import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { cursor, inFont } from "../../../../../shared/ui/bands.js";
import {
  CLASSIC,
  NO_PAPER,
  PAPER,
  PLAIN,
  SPEECH,
  TAG,
  pickedSkin,
} from "../../../../../shared/theme/frame-kinds.js";
import { frameOf } from "../../../../../shared/ui/frames/frames.js";
import { speechSkin } from "../../../../../shared/ui/frames/components/speech.js";
import {
  GAME,
  boxSkin,
  classicBoxLayers,
  framedBox,
  stylePanel,
} from "../../../../../shared/ui/style-kit.js";
import { paperSheet } from "../../../../../shared/ui/paper-preview.js";
import { sampleSlot } from "../../../../../shared/ui/frames/components/portrait-frame.js";
import {
  framedTag,
  tagInk,
  tagInsets,
} from "../../../../../shared/ui/frames/components/tag-frame.js";
import { SIZES, TYPE, glassFill, withAlpha } from "../../../../../shared/theme/tokens.js";
import { FRAME_PAD_X, SPEECH as BUBBLE } from "../../../../../shared/theme/window-skin.js";

const SCENE = SIZES.frameScene;
const RING = 2;
const GAP = 6;
const WINDOW_SIZE = Object.freeze({ width: 148, height: 76 });
const BUBBLE_HEIGHT = 44;
const MINE_WIDTH = 190;
const TAG_SAMPLE = Object.freeze({ width: 96, height: 48 });
const TAG_LINE = 12;
const ROW_HEIGHT = 20;
const BUBBLE_PAD = Object.freeze({ x: 8, y: 4 });
const BOX_PAD = Object.freeze({ x: 4, y: 0 });
const CLASSIC_PAD = 13;
const SIMPLE_RADIUS = 6;
const CLASSIC_BUBBLE_PAD = 12;

const TEXT = Object.freeze({
  team: "Team",
  map: "Map",
  title: "Allow Bash?",
  yes: "Yes",
  answer: "All 12 tests pass.",
  mine: "Run the tests",
  tag: Object.freeze([
    ["name", "Gallade"],
    ["time", "16m 13s"],
  ]),
});

export function sceneFrames(frames, pick) {
  if (pick === undefined || pick === null) return frames;
  return { ...frames, [pick.kind]: pick.id };
}

function ringed(content, on, size, paint) {
  const color = on ? paint.t.blue : withAlpha(paint.t.blue, 0);
  return div()
    .flex_none()
    .w(size.width + 2 * RING)
    .h(size.height + 2 * RING)
    .p(RING - 1)
    .rounded(SIZES.radius.control)
    .border(1)
    .border_color(color)
    .child(content);
}

function pixel(text, color, paint) {
  return inFont(div(), paint.fonts.pixel)
    .flex_none()
    .truncate()
    .text_size(TYPE.pixel.menu)
    .text_color(color)
    .child(text);
}

function body(text, color, paint) {
  return inFont(div(), paint.fonts.body)
    .flex_none()
    .truncate()
    .text_size(TYPE.body.name)
    .text_color(color)
    .child(text);
}

function pickRow(text, selected, color, look, paint) {
  return h_flex()
    .flex_none()
    .h(ROW_HEIGHT)
    .items_center()
    .rounded(SIZES.radius.control)
    .when(selected, (el) => el.bg(paint.t.selected))
    .child(cursor(selected, true, look))
    .child(pixel(text, color, paint));
}

function uiWindow(paint, look) {
  const panel = stylePanel(
    v_flex().relative().flex_none().w(WINDOW_SIZE.width).h(WINDOW_SIZE.height),
    { ...paint, style: GAME },
    { token: "glassChat", radius: SIZES.radius.card, ...WINDOW_SIZE }
  );
  return panel
    .child(pickRow(TEXT.team, true, paint.t.t1, look, paint))
    .child(pickRow(TEXT.map, false, paint.t.t1, look, paint));
}

function framed(id, color, size, pad) {
  return framedBox(v_flex().relative().flex_none().w(size.width).h(size.height).justify_center(), {
    id,
    family: SPEECH,
    color,
    pad,
    ...size,
  });
}

function boxContent(el, ink, look, paint) {
  return el.child(pixel(TEXT.title, ink, paint)).child(pickRow(TEXT.yes, true, ink, look, paint));
}

function messageBox(paint, look, size) {
  const skin = boxSkin(paint.frames.box);
  if (skin !== null)
    return boxContent(framed(skin.id, skin.fill, size, BOX_PAD), skin.ink, look, paint);
  const shell = v_flex()
    .relative()
    .flex_none()
    .w(size.width)
    .h(size.height)
    .justify_center()
    .px(CLASSIC_PAD)
    .children(classicBoxLayers(paint, size));
  return boxContent(shell, paint.t.skinInk, look, paint);
}

function framedBubble(id, text, size, paint) {
  const { fill, ink } = frameOf(id, SPEECH);
  return framed(id, fill, size, BUBBLE_PAD).child(body(text, ink, paint));
}

function plainBubble(_id, text, size, paint) {
  const shell = v_flex()
    .flex_none()
    .w(size.width)
    .h(size.height)
    .justify_center()
    .px(BUBBLE_PAD.x)
    .rounded(SIMPLE_RADIUS)
    .border(1)
    .border_color(paint.t.hairline);
  return shell.child(body(text, paint.t.t1, paint));
}

function classicBubble(_id, text, size, paint) {
  const shell = speechSkin(
    v_flex().flex_none().w(size.width).h(size.height).justify_center().px(CLASSIC_BUBBLE_PAD)
  );
  return shell.child(body(text, BUBBLE.ink, paint));
}

function tagLayers(skin, paint) {
  if (skin === null) return classicBoxLayers(paint, TAG_SAMPLE);
  return [framedTag(skin, TAG_SAMPLE.width, TAG_SAMPLE.height)];
}

function tagSample(paint) {
  const skin = pickedSkin(paint.frames, TAG);
  const room = tagInsets(skin);
  const lines = TEXT.tag.map(([role, text]) =>
    pixel(text, tagInk(skin, role), paint).h(TAG_LINE).line_height(`${TAG_LINE}px`)
  );
  const shell = v_flex()
    .relative()
    .flex_none()
    .w(TAG_SAMPLE.width)
    .h(TAG_SAMPLE.height)
    .justify_center()
    .pl(room.left + FRAME_PAD_X)
    .pr(room.right + FRAME_PAD_X);
  return shell.children(tagLayers(skin, paint)).children(lines);
}

const BUBBLE_BY_CHOICE = { [PLAIN]: plainBubble, [CLASSIC]: classicBubble };

function bubble(id, text, size, paint) {
  return (BUBBLE_BY_CHOICE[id] ?? framedBubble)(id, text, size, paint);
}

function sceneShell({ width, height }, paint) {
  return v_flex()
    .id("frame-scene")
    .flex_none()
    .w(width)
    .h(height)
    .p(SCENE.pad)
    .gap(GAP)
    .rounded(SIZES.radius.control)
    .border(1)
    .border_color(paint.t.keyline)
    .bg(glassFill(paint.t.glassChat, paint.style));
}

function showsPaper(pick) {
  return pick?.kind === PAPER && pick.id !== NO_PAPER;
}

export function frameScene({ look, pick, width, height }, paint) {
  if (showsPaper(pick))
    return sceneShell({ width, height }, paint)
      .items_center()
      .justify_center()
      .child(paperSheet(pick.id));
  const frames = sceneFrames(paint.frames, pick);
  const shown = { ...paint, frames, frame: frames.ui };
  const inner = width - 2 - 2 * SCENE.pad;
  const boxSize = { width: inner - WINDOW_SIZE.width - GAP - 4 * RING, height: WINDOW_SIZE.height };
  const answerSize = { width: inner - TAG_SAMPLE.width - GAP - 4 * RING, height: BUBBLE_HEIGHT };
  const mineSize = { width: MINE_WIDTH, height: BUBBLE_HEIGHT };
  const on = (kind) => pick?.kind === kind;
  const top = h_flex()
    .flex_none()
    .gap(GAP)
    .child(ringed(uiWindow(shown, look), on("ui"), WINDOW_SIZE, shown))
    .child(ringed(messageBox(shown, look, boxSize), on("box"), boxSize, shown));
  const answer = h_flex()
    .flex_none()
    .gap(GAP)
    .child(
      ringed(bubble(frames.answer, TEXT.answer, answerSize, shown), on("answer"), answerSize, shown)
    )
    .child(ringed(tagSample(shown), on(TAG), TAG_SAMPLE, shown));
  const slot = sampleSlot(shown, shown.mode);
  const mine = h_flex()
    .flex_none()
    .w_full()
    .items_center()
    .justify_between()
    .child(ringed(slot.view, on("portrait"), slot.box, shown))
    .child(ringed(bubble(frames.mine, TEXT.mine, mineSize, shown), on("mine"), mineSize, shown));
  return sceneShell({ width, height }, paint).children([top, answer, mine]);
}
