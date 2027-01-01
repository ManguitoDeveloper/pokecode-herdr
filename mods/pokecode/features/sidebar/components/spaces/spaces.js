import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { cursor, inFont, paintOf } from "../../../../shared/ui/bands.js";
import { MOTION, SIZES, TYPE, withAlpha } from "../../../../shared/theme/tokens.js";
import { gitTail } from "../../../../shared/lib/git/git.js";
import { pulsing } from "../../../../shared/ui/pulse.js";
import { waitingMark, waitingName } from "../../../../shared/ui/waiting-mark.js";
import { dropMark, statusDot, tileFill } from "./spaces.model.js";

const ICON_DIR = "mods/workspace-chrome";
const ROW_PAD_X = 8;
const ROW_GAP = 8;
const TILE = 26;
const TILE_RADIUS = 8;
const TILE_LETTER = 12.5;
const DOT = 8;
const TREE_ROW = 38;
const TREE_INDENT = 22;
const TREE_ICON = 13;
const NAME_MIN = 48;
const TAIL_GAP = 5;
const RAIL_CELL = { width: 40, height: 36 };
const EMPTY_ROW = 28;
const EMPTY_ICON = 12;
const EMPTY_TEXT = 12;
const DROP_LINE = 2;
const PRESSED_OPACITY = 0.5;
const PULSE = {
  from: MOTION.barPulseRange[0],
  to: MOTION.barPulseRange[1],
  period: MOTION.pulseMs,
};

function statusMark(row, paint) {
  if (row.status === "blocked")
    return div().absolute().right(-3).bottom(-3).child(waitingMark(paint));
  const dot = statusDot(row.status);
  if (!dot) return null;
  return div()
    .absolute()
    .right(-2)
    .bottom(-2)
    .size(DOT)
    .rounded(DOT / 2)
    .border(1)
    .border_color(paint.t.keyline)
    .bg(paint.t[dot.token])
    .when(dot.pulse, (el) => pulsing(el, PULSE, { reduced: paint.reduceMotion }));
}

function letterTile(row, paint) {
  const mark = statusMark(row, paint);
  return div()
    .relative()
    .flex_none()
    .size(TILE)
    .child(
      h_flex()
        .size_full()
        .items_center()
        .justify_center()
        .rounded(TILE_RADIUS)
        .bg(tileFill(row.color, paint.t))
        .child(
          inFont(div(), paint.fonts.body)
            .text_size(TILE_LETTER)
            .font_bold()
            .text_color(paint.t.onAccent)
            .child(row.letter)
        )
    )
    .when(mark !== null, (el) => el.child(mark));
}

function tailOf(info, row, paint) {
  return h_flex()
    .flex_none()
    .gap(TAIL_GAP)
    .justify_end()
    .items_center()
    .when(info.ahead > 0, (el) =>
      el.child(
        inFont(div(), paint.fonts.mono)
          .flex_none()
          .text_size(TYPE.mono.line)
          .text_color(paint.t.mint)
          .child(`↑${info.ahead}`)
      )
    )
    .when(info.behind > 0, (el) =>
      el.child(
        inFont(div(), paint.fonts.mono)
          .flex_none()
          .text_size(TYPE.mono.line)
          .text_color(paint.t.red)
          .child(`↓${info.behind}`)
      )
    )
    .when(row.count > 0, (el) =>
      el.child(
        inFont(div(), paint.fonts.pixel)
          .flex_none()
          .text_size(TYPE.pixel.number)
          .text_color(paint.t.t3)
          .child(String(row.count))
      )
    );
}

function nameBlock(row, info, paint) {
  const { where } = info;
  return v_flex()
    .flex_1()
    .min_w(NAME_MIN)
    .child(
      inFont(div(), paint.fonts.body)
        .truncate()
        .text_size(TYPE.body.name)
        .font_medium()
        .text_color(paint.t.t1)
        .child(row.name)
    )
    .when(Boolean(where), (el) =>
      el.child(
        inFont(div(), paint.fonts.mono)
          .truncate()
          .text_size(TYPE.mono.line)
          .text_color(paint.t.t3)
          .child(where)
      )
    );
}

function dropLine(mark, paint) {
  return div()
    .absolute()
    .left(0)
    .right(0)
    .h(DROP_LINE)
    .bg(paint.t.blue)
    .when(mark === "after", (el) => el.bottom(0))
    .when(mark === "before", (el) => el.top(0));
}

function pointer(el, row, model, handlers) {
  const mark = dropMark(model.drag, model.all, row);
  const lifted = model.drag.pressed === row.id && model.drag.over !== row.id;
  return el
    .role("button")
    .accessibility_label(waitingName(row.name, row.status === "blocked"))
    .aria_selected(row.active === true)
    .when(lifted, (node) => node.opacity(PRESSED_OPACITY))
    .when(mark !== null, (node) => node.child(dropLine(mark, model.paint)))
    .on_mouse_down("left", (_event, cx) => {
      cx.stop_propagation();
      handlers.press(row, cx);
    })
    .on_mouse_down("right", (_event, cx) => {
      cx.stop_propagation();
      handlers.menu(row, cx);
    })
    .on_mouse_move((_event, cx) => handlers.hover(row, cx))
    .on_mouse_up("left", (_event, cx) => {
      cx.stop_propagation();
      handlers.release(row, cx);
    });
}

function selectedStyle(el, selected, paint) {
  return el
    .border(1)
    .border_color(withAlpha(paint.t.selectedRing, 0))
    .when(selected, (node) => node.bg(paint.t.selected).border_color(paint.t.selectedRing))
    .when(!selected, (node) => node.hover((state) => state.bg(paint.t.hover)));
}

function fullRow(row, model, handlers) {
  const { paint } = model;
  const info = gitTail(row.git, row.name, { tree: Boolean(row.tree) });
  const lead = row.tree
    ? svg(`${ICON_DIR}/branch.svg`).flex_none().size(TREE_ICON).text_color(paint.t.t3)
    : letterTile(row, paint);
  const base = h_flex()
    .id(`space-${row.id}`)
    .relative()
    .flex_none()
    .h(row.tree ? TREE_ROW : SIZES.sidebar.spaceRow)
    .px(ROW_PAD_X)
    .gap(ROW_GAP)
    .items_center()
    .cursor_pointer()
    .rounded(SIZES.radius.row)
    .when(Boolean(row.tree), (el) => el.pl(TREE_INDENT))
    .child(cursor(row.active, paint.reduceMotion, model.look, false))
    .child(lead)
    .child(nameBlock(row, info, paint))
    .child(tailOf(info, row, paint));
  return pointer(selectedStyle(base, row.active, paint), row, model, handlers);
}

function railCell(row, model, handlers) {
  const { paint } = model;
  const base = h_flex()
    .id(`space-${row.id}`)
    .relative()
    .flex_none()
    .w(RAIL_CELL.width)
    .h(RAIL_CELL.height)
    .items_center()
    .justify_center()
    .cursor_pointer()
    .rounded(SIZES.radius.row)
    .tooltip(row.name)
    .child(letterTile(row, paint));
  return pointer(selectedStyle(base, row.active, paint), row, model, handlers);
}

export function spaceRows(model, handlers) {
  const paint = paintOf(model.look);
  if (!paint) return [];
  const draw = model.compact ? railCell : fullRow;
  const own = { ...model, paint };
  return model.rows.map((row) => draw(row, own, handlers));
}

export function renderNewSpace(model, handlers) {
  const paint = paintOf(model.look);
  if (!paint) return div();
  const base = h_flex()
    .id(`space-new-${model.machine ?? "local"}`)
    .flex_none()
    .h(EMPTY_ROW)
    .items_center()
    .rounded(SIZES.radius.row)
    .cursor_pointer()
    .text_color(paint.t.t3)
    .hover((state) => state.bg(paint.t.hover))
    .on_click((_event, cx) => handlers.newSpace(model.machine, cx))
    .child(svg(`${ICON_DIR}/plus.svg`).flex_none().size(EMPTY_ICON));
  if (model.compact)
    return base
      .w(RAIL_CELL.width)
      .justify_center()
      .tooltip(`New space on ${model.machine ?? "this computer"}`);
  return base
    .px(ROW_PAD_X)
    .gap(ROW_GAP)
    .child(inFont(div(), paint.fonts.body).text_size(EMPTY_TEXT).child("New space there"));
}
