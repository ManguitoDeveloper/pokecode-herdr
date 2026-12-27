import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spritePath, uiPath } from "../../../../shared/assets/assets.js";
import { MOTION, SIZES, TYPE, withAlpha } from "../../../../shared/theme/tokens.js";
import { CURSOR_SLOT, cursor, glyph, inFont, paintOf } from "../../../../shared/ui/bands.js";
import { mascotMark } from "../../../../shared/ui/mascot/mascot.js";
import { DEFAULT_MASCOT } from "../../../../shared/lib/harness/harness.js";
import { mascotArt, mascotFile } from "../../../../shared/lib/harness/mascot-art.js";
import { hpTrack } from "../../../../shared/ui/hp-bar/hp-bar.js";
import { STATUS_LOOK } from "./agents.model.js";
import { anchoredAgentMenu } from "./agents.view.js";

const PIN_GLYPH = "mods/workspace-chrome/pin.svg";
const ROW_PAD = 8;
const ROW_GAP = 8;
const LIST_GAP = 2;
const CARD = SIZES.partySlot;
const CARD_BORDER = 1;
export const SCALE = 2;
const DOT = 8;
const HALO = 1;
const TEXT_LINE = 1.25;
const DOT_OUT = 2;
const PIN = 12;
const SUB_ICON = 18;
const SUB_INDENT = CARD.padX + CURSOR_SLOT + ROW_GAP + 10;
const SUB_TITLE = 12.5;
const TREE = { column: 9, gap: 4, height: 17, lift: -4, width: 1.5, radius: 6 };
const GROUP_ROW = 26;
const RAIL_TILE = 40;
const RAIL_GAP = 4;
const { room: ROOM, large: LARGE_BOX } = mascotArt(DEFAULT_MASCOT);
const RAIL_TOP = Math.max(
  RAIL_GAP,
  ROOM[1] * SCALE - LARGE_BOX[1] - (RAIL_TILE - LARGE_BOX[1]) / 2
);
const BAR_MIN = 24;
const WORD_MAX = 76;
const IDLE_RING = 1.5;
const FOLD_CHIP = { height: 18, pad: 4 };
const PLACEHOLDER_PAD = { x: 16, y: 20, gap: 6 };
const EMPTY_FOLDED = new Set();

const GROUP_TONE = { pinned: "t3", needs: "red", done: "blue", working: "amber", idle: "t3" };

const PLACEHOLDERS = {
  loading: {
    art: "sleep-19x14.png",
    size: [19, 14],
    title: "Looking for agents",
    note: "Checking Herdr and the chat engine.",
  },
  empty: {
    art: "krabby-36.png",
    size: [36, 36],
    title: "No agents yet",
    note: "Press ⌘T for a new chat, or run Claude in a terminal tab.",
  },
};

const FACE_BUILDERS = {
  mascot: (face, size) =>
    image(mascotFile(face.mascot, `${face.mascot}-${size}.png`))
      .w(size)
      .h(size)
      .flex_none(),
  program: (face, size, paint) => {
    if (face.tint) return svg(face.path).w(size).h(size).flex_none().text_color(paint.t.t1);
    return image(face.path).w(size).h(size).flex_none();
  },
  species: (face, size) => image(face.path).w(size).h(size).flex_none(),
};

function lookOf(status) {
  return STATUS_LOOK[status] ?? STATUS_LOOK.idle;
}

function wordOf(row) {
  return row.word ?? lookOf(row.status).word;
}

function labelText(paint, family, size, color, content) {
  return inFont(div(), family).text_size(size).text_color(color).whitespace_nowrap().child(content);
}

function faceNode(face, size, paint) {
  return FACE_BUILDERS[face.kind](face, size, paint);
}

function statusDot(paint, status) {
  const { t } = paint;
  const look = lookOf(status);
  const dot = div()
    .flex_none()
    .w(DOT)
    .h(DOT)
    .rounded(DOT / 2);
  if (look.dim) return dot.border(IDLE_RING).border_color(t.t3);
  return dot.bg(t[look.tone]);
}

function haloDot(paint, status) {
  return div()
    .flex_none()
    .rounded(DOT / 2 + HALO)
    .border(HALO)
    .border_color(paint.t.halo)
    .child(statusDot(paint, status));
}

function barPulse(paint, status) {
  if (status !== "working" || paint.reduceMotion) return null;
  return MOTION.barPulseRange;
}

function statusBar(paint, status) {
  const look = lookOf(status);
  return div()
    .flex_1()
    .min_w(BAR_MIN)
    .child(
      hpTrack({ ratio: look.fill, tone: look.strip, dim: look.dim, pulse: barPulse(paint, status) })
    );
}

function wordColor(paint, row) {
  const { t } = paint;
  if (row.word && row.status === "working") return t.krab;
  return t[lookOf(row.status).tone];
}

function faceBox(face) {
  if (face.kind === "mascot") return mascotArt(face.mascot).large;
  return [CARD.face, CARD.face];
}

function markNode(row, paint, handlers) {
  const { mascot } = row.face;
  if (handlers?.mark === undefined) return mascotMark(mascot, row.mark, SCALE, paint.reduceMotion);
  return handlers.mark(row) ?? mascotMark(mascot, row.mark, SCALE, true);
}

function slotFace(row, paint, handlers) {
  const { face } = row;
  const [width, height] = faceBox(face);
  if (face.kind === "mascot") return markNode(row, paint, handlers);
  if (face.kind === "species")
    return image(spritePath(face.species, "icon.png")).w(width).h(height).flex_none();
  return faceNode(face, width, paint);
}

function faceMark(row, paint, handlers) {
  const [width, height] = faceBox(row.face);
  return div()
    .relative()
    .flex_none()
    .w(width)
    .h(height)
    .child(slotFace(row, paint, handlers))
    .when(row.face.kind !== "mascot", (el) =>
      el.child(div().absolute().right(-DOT_OUT).bottom(-DOT_OUT).child(haloDot(paint, row.status)))
    );
}

function subLine(row) {
  return [row.space, row.clock].filter(Boolean).join(" · ");
}

function foldChip(row, paint, model, handlers) {
  const { t } = paint;
  const open = !model.folded.has(row.key);
  const color = open ? t.t3 : t[lookOf(row.counts.top).tone];
  const arrow = open ? glyph("cursor-down", [12, 8], t.t3) : glyph("cursor-right", [8, 12], color);
  return h_flex()
    .id(`agent-fold-${row.key}`)
    .flex_none()
    .h(FOLD_CHIP.height)
    .px(FOLD_CHIP.pad)
    .gap(FOLD_CHIP.pad)
    .items_center()
    .rounded(SIZES.radius.hint)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .accessibility_label(`${row.counts.total} helpers`)
    .on_click((_event, cx) => {
      cx.stop_propagation();
      handlers?.onFold?.(row.key, cx);
    })
    .child(arrow)
    .child(labelText(paint, paint.fonts.pixel, TYPE.pixel.footer, color, String(row.counts.total)));
}

function titleLine(row, paint, model, handlers) {
  const { t } = paint;
  let titleColor = t.t1;
  if (row.status === "idle") titleColor = t.t2;
  return h_flex()
    .items_center()
    .gap(FOLD_CHIP.pad)
    .child(
      div()
        .flex_1()
        .min_w_0()
        .truncate()
        .text_size(TYPE.body.name)
        .line_height(TEXT_LINE)
        .font_medium()
        .text_color(titleColor)
        .child(row.title)
    )
    .when(row.pinned, (el) => el.child(svg(PIN_GLYPH).flex_none().w(PIN).h(PIN).text_color(t.t3)))
    .when(row.counts.total > 0, (el) => el.child(foldChip(row, paint, model, handlers)));
}

function progress(row, paint) {
  if (row.status === "idle") return null;
  if (row.status === "working" && row.tool) {
    return labelText(paint, paint.fonts.mono, TYPE.mono.line, paint.t.t3, row.tool)
      .flex_1()
      .min_w_0()
      .truncate();
  }
  return statusBar(paint, row.status);
}

function barLine(row, paint) {
  return h_flex()
    .items_center()
    .gap(ROW_GAP - 2)
    .when(row.status !== "idle", (el) => el.child(progress(row, paint)))
    .child(
      labelText(paint, paint.fonts.body, TYPE.body.hint, wordColor(paint, row), wordOf(row))
        .line_height(TEXT_LINE)
        .flex_none()
        .max_w(WORD_MAX)
        .truncate()
    );
}

function pressHandlers(row, handlers) {
  return {
    open: (_event, cx) => handlers?.onOpen?.(row, cx),
    menu: (event, cx) => {
      cx.stop_propagation();
      handlers?.onMenu?.(row, cx, event.position);
    },
  };
}

function slotRow(row, paint, model, handlers) {
  const { t } = paint;
  const press = pressHandlers(row, handlers);
  const hot = model.cursor === row.key;
  const sub = subLine(row);
  return h_flex()
    .id(`agent-${row.key}`)
    .flex_none()
    .w_full()
    .px(CARD.padX)
    .py(CARD.padY)
    .gap(ROW_GAP)
    .items_center()
    .rounded(SIZES.radius.row)
    .border(CARD_BORDER)
    .border_color(withAlpha(t.selectedRing, 0))
    .cursor_pointer()
    .when(row.selected, (el) => el.bg(t.selected).border_color(t.selectedRing))
    .when(!row.selected, (el) => el.hover((s) => s.bg(t.hover)))
    .when(hot && !row.selected, (el) => el.bg(t.hover))
    .accessibility_label(`${row.title}, ${wordOf(row)}`)
    .on_click(press.open)
    .on_mouse_down("right", press.menu)
    .child(cursor(row.selected || hot, paint.reduceMotion, model.look, hot))
    .child(faceMark(row, paint, handlers))
    .child(
      v_flex()
        .flex_1()
        .min_w_0()
        .gap(LIST_GAP)
        .child(titleLine(row, paint, model, handlers))
        .when(sub !== "", (el) =>
          el.child(
            div()
              .truncate()
              .text_size(TYPE.body.meta)
              .line_height(TEXT_LINE)
              .text_color(t.t3)
              .child(sub)
          )
        )
        .child(barLine(row, paint))
    )
    .when(row.unread, (el) =>
      el.child(
        div()
          .flex_none()
          .w(DOT)
          .h(DOT)
          .rounded(DOT / 2)
          .bg(t.blue)
      )
    );
}

function treeSegment(line, paint) {
  return div()
    .self_start()
    .mt(TREE.lift)
    .w(TREE.column)
    .h(TREE.height)
    .mr(TREE.gap)
    .flex_none()
    .when(line !== "", (el) => el.border_l(TREE.width).border_color(paint.t.ring))
    .when(line === "└" || line === "├", (el) => el.border_b(TREE.width).rounded_bl(TREE.radius));
}

function subRow(row, paint, model, handlers) {
  const { t } = paint;
  const press = pressHandlers(row, handlers);
  return h_flex()
    .id(`agent-${row.key}`)
    .flex_none()
    .w_full()
    .h(CARD.sub)
    .pl(SUB_INDENT)
    .pr(ROW_PAD)
    .items_center()
    .rounded(SIZES.radius.control)
    .cursor_pointer()
    .when(row.selected || model.cursor === row.key, (el) => el.bg(t.raise))
    .when(!row.selected, (el) => el.hover((s) => s.bg(t.hover)))
    .accessibility_label(`${row.title}, ${lookOf(row.status).word}`)
    .on_click(press.open)
    .on_mouse_down("right", press.menu)
    .children(row.lines.map((line) => treeSegment(line, paint)))
    .child(
      div()
        .mr(ROW_GAP)
        .flex_none()
        .child(faceNode(row.face, SUB_ICON, paint))
    )
    .child(
      div().flex_1().min_w_0().truncate().text_size(SUB_TITLE).text_color(t.t2).child(row.title)
    )
    .when(row.clock !== "", (el) =>
      el.child(
        div().flex_none().mr(ROW_GAP).text_size(TYPE.body.meta).text_color(t.t3).child(row.clock)
      )
    )
    .child(statusDot(paint, row.status));
}

function withMenu(row, node, paint, model, handlers) {
  if (model.menu?.key !== row.key || model.menu.at !== undefined) return [node];
  return [anchoredAgentMenu({ row, trigger: node, paint, model, handlers })];
}

function rowNodes(row, paint, model, handlers) {
  const own = withMenu(row, slotRow(row, paint, model, handlers), paint, model, handlers);
  if (model.folded.has(row.key)) return own;
  const kids = row.children.flatMap((child) =>
    withMenu(child, subRow(child, paint, model, handlers), paint, model, handlers)
  );
  return [...own, ...kids];
}

function cardBlock(row, paint, model, handlers) {
  return v_flex()
    .flex_none()
    .w_full()
    .gap(LIST_GAP)
    .children(rowNodes(row, paint, model, handlers));
}

function groupHeader(section, paint, handlers) {
  const { t } = paint;
  return h_flex()
    .id(`agent-group-${section.key}`)
    .flex_none()
    .w_full()
    .h(GROUP_ROW)
    .px(CARD.padX + CARD_BORDER)
    .gap(ROW_GAP - 2)
    .items_center()
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click((_event, cx) => handlers?.onFold?.(`group:${section.key}`, cx))
    .child(
      labelText(
        paint,
        paint.fonts.pixel,
        TYPE.pixel.footer,
        t[GROUP_TONE[section.key]],
        section.label
      )
    )
    .child(labelText(paint, paint.fonts.pixel, TYPE.pixel.footer, t.t3, String(section.count)))
    .child(div().flex_1())
    .when(section.folded, (el) =>
      el.child(statusDot(paint, section.top)).child(glyph("cursor-right", [8, 12], t.t3))
    );
}

function sectionNodes(section, paint, model, handlers) {
  const header = groupHeader(section, paint, handlers);
  if (section.folded) return [header];
  return [header, ...section.rows.map((row) => cardBlock(row, paint, model, handlers))];
}

function placeholder(state, paint) {
  const copy = PLACEHOLDERS[state];
  return v_flex()
    .id("agents-placeholder")
    .w_full()
    .items_center()
    .px(PLACEHOLDER_PAD.x)
    .py(PLACEHOLDER_PAD.y)
    .gap(PLACEHOLDER_PAD.gap)
    .child(image(uiPath("krabby", copy.art)).w(copy.size[0]).h(copy.size[1]).flex_none())
    .child(labelText(paint, paint.fonts.pixel, TYPE.pixel.band, paint.t.t1, copy.title))
    .child(div().text_center().text_size(TYPE.body.meta).text_color(paint.t.t3).child(copy.note));
}

function railPlaceholder(state) {
  const copy = PLACEHOLDERS[state];
  return v_flex()
    .id("agents-placeholder")
    .w_full()
    .flex_1()
    .items_center()
    .py(PLACEHOLDER_PAD.y)
    .tooltip(`${copy.title}. ${copy.note}`)
    .child(image(uiPath("krabby", copy.art)).w(copy.size[0]).h(copy.size[1]).flex_none());
}

function railTip(row) {
  return [row.title, wordOf(row), row.tool].filter(Boolean).join(" · ");
}

function railRow(row, paint, handlers) {
  const { t } = paint;
  const press = pressHandlers(row, handlers);
  return div()
    .id(`agent-rail-${row.key}`)
    .flex_none()
    .w(RAIL_TILE)
    .h(RAIL_TILE)
    .flex()
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.row)
    .cursor_pointer()
    .when(row.selected, (el) => el.bg(t.selected).border(1).border_color(t.selectedRing))
    .when(!row.selected, (el) => el.hover((s) => s.bg(t.hover)))
    .tooltip(railTip(row))
    .accessibility_label(railTip(row))
    .on_click(press.open)
    .on_mouse_down("right", press.menu)
    .child(faceMark(row, paint, handlers));
}

function scroller(id) {
  return v_flex().id(id).w_full().flex_1().min_h_0().overflow_y_scroll();
}

export function renderAgents(model, handlers) {
  const paint = paintOf(model.look);
  if (!paint) return div();
  if (Object.hasOwn(PLACEHOLDERS, model.state) && model.rail === true)
    return railPlaceholder(model.state);
  if (Object.hasOwn(PLACEHOLDERS, model.state)) return placeholder(model.state, paint);
  const view = { folded: EMPTY_FOLDED, menu: null, cursor: null, ...model };
  if (view.rail === true) {
    return scroller("agents-rail")
      .items_center()
      .gap(RAIL_GAP)
      .pt(RAIL_TOP)
      .pb(RAIL_GAP)
      .children(
        view.sections.flatMap((section) => section.rows.map((row) => railRow(row, paint, handlers)))
      );
  }
  return scroller("agents-list")
    .px(ROW_PAD)
    .pb(ROW_PAD)
    .gap(CARD.gap)
    .children(view.sections.flatMap((section) => sectionNodes(section, paint, view, handlers)));
}
