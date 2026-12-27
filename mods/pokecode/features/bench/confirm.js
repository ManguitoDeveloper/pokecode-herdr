import { View, div, image } from "gpui-kit";
import { v_flex } from "gpui-base";
import { uiPath } from "../../shared/assets/assets.js";
import { SPEECH } from "../../shared/theme/frame-kinds.js";
import { frameInsets } from "../../shared/ui/frames/frames.js";
import { boxSkin, boxTokens, gameLayers } from "../../shared/ui/style-kit.js";
import { cursor, typed } from "./chrome.js";
import { normalizePath } from "./repos.js";
import { fontsOf, pressable } from "./scmui.js";

/** @public */
export const HINTS = [];

const SKIN = "blocked";
const FRAME = 10;
const FRAME_REACH = 4;
const EDGE_LONG = 640;
const BLEED = 1;
export const BOX_WIDTH = 440;
const LINE_HEIGHT = 18;
const MAX_LINES = 6;
const CHOICE_HEIGHT = 26;
/** @public */
export const CHOICES = [
  { id: "cancel", label: "Cancel" },
  { id: "discard", label: "Discard" },
];

const TITLE_HEIGHT = 24;
const WELL_PAD = 6;
const WARNING_HEIGHT = 34;
const GAP = 8;
const FRAME_PAD = 4;
const INSET = FRAME + FRAME_PAD;
const SCRIM_MARGIN = 12;
const UNTRACKED_NOTE = "  (to Trash)";

/** @public */
export function frameLayout(width, height) {
  const across = Math.max(0, width - 2 * FRAME) + 2 * BLEED;
  const lowTop = height - FRAME - FRAME_REACH;
  const down = Math.max(0, lowTop - FRAME) + 2 * BLEED;
  const farLeft = width - FRAME;
  const flat = { width: EDGE_LONG, height: FRAME };
  const tall = { width: FRAME, height: EDGE_LONG };
  const corner = { width: FRAME, height: FRAME };
  const low = { width: FRAME, height: FRAME + FRAME_REACH };
  return [
    { piece: "t", left: FRAME - BLEED, top: 0, width: across, height: FRAME, native: flat },
    {
      piece: "b",
      left: FRAME - BLEED,
      top: height - FRAME,
      width: across,
      height: FRAME,
      native: flat,
    },
    { piece: "l", left: 0, top: FRAME - BLEED, width: FRAME, height: down, native: tall },
    { piece: "r", left: farLeft, top: FRAME - BLEED, width: FRAME, height: down, native: tall },
    { piece: "tl", left: 0, top: 0, ...corner, native: corner },
    { piece: "tr", left: farLeft, top: 0, ...corner, native: corner },
    { piece: "bl", left: 0, top: lowTop, ...low, native: low },
    { piece: "br", left: farLeft, top: lowTop, ...low, native: low },
  ];
}

export function agentsWorkingIn(root, agents, panes) {
  const base = normalizePath(root);
  const folders = new Map(panes.map((pane) => [pane.pane, pane.cwd]));
  return agents.filter((agent) => {
    if (agent.status !== "working") return false;
    const cwd = folders.get(agent.pane);
    if (typeof cwd !== "string") return false;
    const where = normalizePath(cwd);
    return where === base || where.startsWith(`${base}/`);
  });
}

function lineOf(file) {
  if (file.group === "untracked") return `${file.path}${UNTRACKED_NOTE}`;
  return file.path;
}

export function confirmSpec({ repo, files, working = [] }) {
  const count = files.length;
  const noun = count === 1 ? "change" : "changes";
  let warning = null;
  if (working.length > 0)
    warning = `An agent is working in ${repo.name}. Discarding may remove its edits.`;
  return { title: `Discard ${count} ${noun}?`, lines: files.map(lineOf), warning, count };
}

export function multiConfirmSpec(groups) {
  if (groups.length === 1) return confirmSpec(groups[0]);
  const files = groups.flatMap((group) =>
    group.files.map((file) => ({ ...file, path: `${group.repo.name}/${file.path}` }))
  );
  const busy = groups.filter((group) => group.working.length > 0).map((group) => group.repo.name);
  let warning = null;
  if (busy.length > 0)
    warning = `An agent is working in ${busy.join(", ")}. Discarding may remove its edits.`;
  return { ...confirmSpec({ repo: groups[0].repo, files }), warning };
}

function choicesOf(spec) {
  return spec.choices ?? CHOICES;
}

function wellHeight(spec) {
  return Math.min(spec.lines.length, MAX_LINES) * LINE_HEIGHT + 2 * WELL_PAD;
}

export function boxHeight(spec, room = { top: INSET, bottom: INSET }) {
  let warning = 0;
  if (spec.warning !== null) warning = WARNING_HEIGHT + GAP;
  const content =
    TITLE_HEIGHT + GAP + wellHeight(spec) + GAP + warning + choicesOf(spec).length * CHOICE_HEIGHT;
  return room.top + room.bottom + content;
}

function roomOf(paint) {
  const skin = boxSkin(paint?.frames?.box);
  if (skin === null) return { left: INSET, top: INSET, right: INSET, bottom: INSET };
  const edge = frameInsets(skin.id, SPEECH);
  return {
    left: edge.left + FRAME_PAD,
    top: edge.top + FRAME_PAD,
    right: edge.right + FRAME_PAD,
    bottom: edge.bottom + FRAME_PAD,
  };
}

function boxLayers(tokens, paint, width, height) {
  const skin = boxSkin(paint?.frames?.box);
  if (skin === null) {
    const inset = FRAME - BLEED;
    return [
      div().absolute().left(inset).top(inset).right(inset).bottom(inset).bg(tokens.skinFill),
      ...frameLayout(width, height).map(skinPiece),
    ];
  }
  const { fill, frame } = gameLayers({
    frame: skin.id,
    color: skin.fill,
    width,
    height,
    family: SPEECH,
  });
  return [fill, ...frame];
}

export function initialConfirm() {
  return { index: 0 };
}

export function reduceConfirm(state, key, choices = CHOICES) {
  if (key === "up") return { state: { index: Math.max(0, state.index - 1) }, result: null };
  if (key === "down")
    return { state: { index: Math.min(choices.length - 1, state.index + 1) }, result: null };
  if (key === "enter") return { state, result: choices[state.index].id };
  if (key === "escape") return { state, result: "cancel" };
  return { state, result: null };
}

function skinPiece(spot) {
  return image(uiPath("windowskin", `${SKIN}/${spot.piece}.png`))
    .absolute()
    .left(spot.left)
    .top(spot.top)
    .w(spot.width)
    .h(spot.height)
    .flex_none();
}

function choiceRow(tokens, fonts, glyphDir, choice, index, state, handlers) {
  const on = state.index === index;
  const row = div()
    .id(`confirm-choice-${choice.id}`)
    .h(CHOICE_HEIGHT)
    .flex()
    .items_center()
    .gap(6)
    .on_hover((hovered, cx) => {
      if (hovered) handlers.onHover(index, cx);
    })
    .child(
      div()
        .w(11)
        .flex_none()
        .when(on, (el) => el.child(cursor(tokens, glyphDir, false)))
    )
    .child(typed(div(), fonts.pixel, 12, tokens.skinInk).child(choice.label));
  return pressable(row, (_event, cx) => handlers.onChoose(choice.id, cx));
}

function lineList(tokens, fonts, spec) {
  return v_flex()
    .id("confirm-lines")
    .w_full()
    .h(wellHeight(spec))
    .flex_none()
    .p(WELL_PAD)
    .bg(tokens.skinWell)
    .rounded(4)
    .overflow_y_scroll()
    .children(
      spec.lines.map((line, index) =>
        typed(div(), fonts.mono, 12.5, tokens.skinInk)
          .id(`confirm-line-${index}`)
          .h(LINE_HEIGHT)
          .flex_none()
          .truncate()
          .child(line)
      )
    );
}

function content(tokens, fonts, spec, state, handlers, glyphDir, room) {
  return v_flex()
    .absolute()
    .left(room.left)
    .top(room.top)
    .right(room.right)
    .bottom(room.bottom)
    .gap(GAP)
    .child(typed(div(), fonts.pixel, 12, tokens.skinInk).h(TITLE_HEIGHT).child(spec.title))
    .child(lineList(tokens, fonts, spec))
    .when(spec.warning !== null, (el) =>
      el.child(typed(div(), fonts.body, 12, tokens.skinInk).h(WARNING_HEIGHT).child(spec.warning))
    )
    .child(
      v_flex().children(
        choicesOf(spec).map((choice, index) =>
          choiceRow(tokens, fonts, glyphDir, choice, index, state, handlers)
        )
      )
    );
}

export function boxWidth(available) {
  if (!Number.isFinite(available)) return BOX_WIDTH;
  return Math.max(2 * INSET + 120, Math.min(BOX_WIDTH, available - 2 * SCRIM_MARGIN));
}

export function confirmBox(
  baseTokens,
  fonts,
  spec,
  state,
  handlers,
  glyphDir,
  width = BOX_WIDTH,
  paint = undefined
) {
  const tokens = boxTokens(baseTokens, boxSkin(paint?.frames?.box));
  const room = roomOf(paint);
  const height = boxHeight(spec, room);
  const box = div()
    .id("confirm-box")
    .relative()
    .w(width)
    .h(height)
    .flex_none()
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .children(boxLayers(tokens, paint, width, height))
    .child(content(tokens, fonts, spec, state, handlers, glyphDir, room));
  return div()
    .id("confirm-scrim")
    .absolute()
    .left(0)
    .top(0)
    .right(0)
    .bottom(0)
    .flex()
    .items_center()
    .justify_center()
    .bg(tokens.shadow)
    .on_mouse_down("left", (_event, cx) => handlers.onChoose("cancel", cx))
    .child(box);
}

/** @public */
export default class ConfirmBox extends View {
  init(props, _cx) {
    this.model = props;
  }

  update(props, _cx) {
    this.model = props;
  }

  render() {
    const model = this.model;
    if (!model?.spec) return div();
    return confirmBox(
      model.look.tokens(),
      fontsOf(model),
      model.spec,
      model.state,
      model.handlers,
      model.glyphDir,
      boxWidth(model.width)
    );
  }
}
