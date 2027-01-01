import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { BAND_HINTS } from "../../../shared/utils/hints.js";
import { inFont, paintOf } from "../../../shared/ui/bands.js";
import { nameOf } from "../../../shared/lib/sessions/chat-names.js";
import { CHIP_ASSETS } from "../../../shared/assets/assets.js";
import { MOTION, SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { mascotMark } from "../../../shared/ui/mascot/mascot.js";
import {
  DEFAULT_ID,
  DEFAULT_MASCOT,
  harnessOf,
  harnessOfPane,
  harnessOfRecord,
  mascotIdOf,
} from "../../../shared/lib/harness/harness.js";
import { mascotPicture } from "../../../shared/lib/harness/mascot-art.js";
import { markOf, mostUrgent } from "../../../shared/ui/mascot/mascot.model.js";
import { spinning } from "../../../shared/ui/pulse.js";
import { waitingMark, waitingName } from "../../../shared/ui/waiting-mark.js";

export const CHIP_WIDTH = Object.freeze({ active: 176, idle: 132 });

const STRIP_PAD = 8;
const CHIP_GAP = 4;
const CHIP_HEIGHT = 32;
const CHIP_PAD = 9;
const ICON_GAP = 8;
const BUTTON = { width: 32, height: 28 };
const PLUS_SIZE = 14;
const PROGRAM_ICON = 16;
const CHIP_SLOT = mascotPicture(DEFAULT_MASCOT, "small").size;
const STATUS_DOT = 7;
const CLOSE_HIT = 20;
const HINT_WIDTH = 84;
const SPIN_SIZE = 14;
const GLYPH_SIZE = 12;
const HINT_KEYS = BAND_HINTS.tabs.map((entry) => entry.keys.join(""));

function chatStatus(meta, tab) {
  const status = mostUrgent(meta.state, tab.status);
  if (status === "idle" && meta.unread === true) return "done";
  return status;
}

function iconOf(kind, status, program) {
  if (kind === "terminal")
    return { type: "program", path: program?.icon ?? null, tint: program?.tint === true };
  if (status === "idle") return { type: "sleep" };
  return { type: "mascot" };
}

const harnessTag = (id) => (id && id !== DEFAULT_ID ? { harness: id } : {});

function sessionChip(tab, id, program, working) {
  const harness = harnessOf(id ?? DEFAULT_ID);
  const status = tab.status ?? "idle";
  const mark = markOf(status, working);
  return {
    chat: null,
    kind: "claude",
    renamable: true,
    ...harnessTag(id),
    mascot: mascotIdOf(harness),
    status,
    mark,
    icon: iconOf(harness.mascot === null ? "terminal" : "claude", mark, program),
  };
}

function chipOf(tab, meta, program, active, names, busy, claude) {
  const base = { key: tab.id, tab: tab.id, active };
  const working = busy.has(tab.id);
  if (meta !== undefined) {
    const status = chatStatus(meta, tab);
    const mark = markOf(status, working);
    return {
      ...base,
      chat: meta.chat,
      kind: "chat",
      renamable: true,
      ...harnessTag(meta.harness),
      title: meta.title || tab.name,
      mascot: mascotIdOf(harnessOfRecord(meta)),
      status,
      mark,
      icon: iconOf("chat", mark, null),
    };
  }
  const title = nameOf(names, tab.id) ?? tab.name;
  if (claude.has(tab.id))
    return { ...base, title, ...sessionChip(tab, claude.get?.(tab.id), program, working) };
  const status = tab.status ?? null;
  const mark = markOf(status, working);
  const harness = harnessOfPane({ program });
  const mascot = mascotIdOf(harness);
  return {
    ...base,
    chat: null,
    kind: "terminal",
    renamable: false,
    ...harnessTag(harness?.id),
    title,
    mascot,
    status,
    mark,
    icon: iconOf(mascot === DEFAULT_MASCOT ? "terminal" : "claude", mark, program),
  };
}

export function chipsOf(
  tabs,
  chats,
  programs = new Map(),
  activeTab = null,
  names = {},
  busy = new Set(),
  claude = new Map()
) {
  const byTab = new Map();
  for (const meta of chats.values()) byTab.set(meta.tab, meta);
  const shown = activeTab ?? tabs.find((tab) => tab.active)?.id ?? null;
  return tabs.map((tab) =>
    chipOf(tab, byTab.get(tab.id), programs.get(tab.id), tab.id === shown, names, busy, claude)
  );
}

export function programsByTab(panes) {
  const programs = new Map();
  for (const pane of panes) {
    if (pane.terminal === null || pane.mod !== undefined) continue;
    if (!programs.has(pane.tab)) programs.set(pane.tab, pane.program);
  }
  return programs;
}

function activeIndex(chips) {
  return chips.findIndex((chip) => chip.active);
}

const widthOf = (chip) => (chip.active ? CHIP_WIDTH.active : CHIP_WIDTH.idle);

export function chipWindow(chips, available) {
  const total = chips.length;
  const active = Math.max(0, activeIndex(chips));
  const room = Math.max(0, available - CHIP_WIDTH.active);
  const capacity = Math.max(1, 1 + Math.floor(room / (CHIP_WIDTH.idle + CHIP_GAP)));
  if (capacity >= total) return { from: 0, to: total, overflow: false };
  const from = Math.min(Math.max(0, active - Math.floor((capacity - 1) / 2)), total - capacity);
  return { from, to: from + capacity, overflow: true };
}

export function pageHint(chips) {
  if (chips.length < 2) return null;
  return { keys: HINT_KEYS, label: `${Math.max(0, activeIndex(chips)) + 1}/${chips.length}` };
}

function statusMark(chip, paint) {
  const { t } = paint;
  if (chip.mark === "working") {
    const arc = svg(CHIP_ASSETS.spinner).flex_none().w(SPIN_SIZE).h(SPIN_SIZE).text_color(t.amber);
    return spinning(arc, MOTION.spinMs, { reduced: paint.reduceMotion });
  }
  if (chip.mark === "blocked") return waitingMark(paint);
  if (chip.mark !== "done") return null;
  return div()
    .flex_none()
    .w(STATUS_DOT)
    .h(STATUS_DOT)
    .rounded(STATUS_DOT / 2)
    .bg(t.blue);
}

function markNode(chip, paint, handlers) {
  if (handlers.mark === undefined) return mascotMark(chip.mascot, chip.mark, 1, paint.reduceMotion);
  return handlers.mark(chip) ?? mascotMark(chip.mascot, chip.mark, 1, true);
}

function icon(chip, paint, handlers) {
  const { type, path, tint } = chip.icon;
  if (type === "mascot" || type === "sleep") {
    return h_flex()
      .relative()
      .flex_none()
      .w(CHIP_SLOT[0])
      .h(CHIP_SLOT[1])
      .child(markNode(chip, paint, handlers));
  }
  if (path !== null && tint)
    return svg(path).flex_none().w(PROGRAM_ICON).h(PROGRAM_ICON).text_color(paint.t.t2);
  if (path !== null) return image(path).flex_none().w(PROGRAM_ICON).h(PROGRAM_ICON);
  const [width, height] = CHIP_ASSETS.terminal.size;
  return svg(CHIP_ASSETS.terminal.path).flex_none().w(width).h(height).text_color(paint.t.t2);
}

function closeButton(chip, paint, handlers) {
  const { t } = paint;
  return div()
    .id(`chat-chip-close-${chip.key}`)
    .flex_none()
    .w(CLOSE_HIT)
    .h(CLOSE_HIT)
    .flex()
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.chip)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .tooltip("Close")
    .on_click((_event, cx) => {
      cx.stop_propagation();
      handlers.close?.(chip, cx);
    })
    .child(svg(CHIP_ASSETS.close).w(GLYPH_SIZE).h(GLYPH_SIZE).text_color(t.t3));
}

function titleText(chip, paint) {
  return inFont(div(), paint.fonts.body)
    .flex_1()
    .min_w_0()
    .truncate()
    .text_size(TYPE.body.name)
    .font_medium()
    .text_color(chip.active ? paint.t.t1 : paint.t.t2)
    .child(chip.title);
}

function chipElement(chip, paint, handlers, edit) {
  const { t } = paint;
  const editing = edit?.key() === chip.key;
  const mark = editing ? null : statusMark(chip, paint);
  const title = editing ? edit.field(paint) : titleText(chip, paint);
  return h_flex()
    .id(`chat-chip-${chip.key}`)
    .when(!editing, (el) =>
      el
        .role("button")
        .accessibility_label(waitingName(chip.title, chip.mark === "blocked"))
        .aria_selected(chip.active)
    )
    .flex_none()
    .w(widthOf(chip))
    .h(CHIP_HEIGHT)
    .px(CHIP_PAD)
    .gap(ICON_GAP)
    .items_center()
    .rounded(SIZES.radius.row)
    .cursor_pointer()
    .when(chip.active, (el) => el.bg(t.raise2).border(1).border_color(t.ring))
    .when(!chip.active, (el) => el.hover((s) => s.bg(t.hover)))
    .on_click((_event, cx) => handlers.select?.(chip, cx))
    .on_mouse_down("right", (event, cx) => {
      cx.stop_propagation();
      handlers.menu?.(chip, event.position, cx);
    })
    .child(icon(chip, paint, handlers))
    .child(title)
    .when(mark !== null, (el) => el.child(mark))
    .when(chip.active && !editing, (el) => el.child(closeButton(chip, paint, handlers)));
}

function addButton(paint, handlers) {
  const { t } = paint;
  return div()
    .id("chat-chip-add")
    .flex_none()
    .w(BUTTON.width)
    .h(BUTTON.height)
    .flex()
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.control)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .tooltip("New tab")
    .on_click((_event, cx) => handlers.newTab?.(cx))
    .child(svg(CHIP_ASSETS.plus).w(PLUS_SIZE).h(PLUS_SIZE).text_color(t.t2));
}

function keysChip(keys, paint) {
  return inFont(h_flex(), paint.fonts.mono)
    .flex_none()
    .h(SIZES.hintChip)
    .px(5)
    .items_center()
    .rounded(SIZES.radius.hint)
    .bg(paint.t.raise2)
    .text_size(TYPE.mono.chip)
    .text_color(paint.t.t2)
    .whitespace_nowrap()
    .child(keys);
}

function hintElement(hint, paint) {
  const [prev, next] = hint.keys;
  const count = inFont(div(), paint.fonts.mono)
    .text_size(TYPE.mono.line)
    .text_color(paint.t.t3)
    .whitespace_nowrap()
    .child(hint.label);
  return h_flex()
    .id("chat-chip-hint")
    .flex_none()
    .gap(CHIP_GAP)
    .items_center()
    .child(keysChip(prev, paint))
    .child(count)
    .child(keysChip(next, paint));
}

function shownChips(chips, width) {
  const hint = pageHint(chips);
  const available =
    width - 2 * STRIP_PAD - BUTTON.width - CHIP_GAP - (hint === null ? 0 : HINT_WIDTH);
  const { from, to } = chipWindow(chips, available);
  return { hint, shown: chips.slice(from, to) };
}

export function addButtonBox(chips, width = SIZES.chat.width) {
  const { shown } = shownChips(chips, width);
  const left = shown.reduce((sum, chip) => sum + widthOf(chip) + CHIP_GAP, STRIP_PAD);
  const top = (SIZES.chat.tabs - BUTTON.height) / 2;
  return { left, top, width: BUTTON.width, height: BUTTON.height };
}

export function renderChips(chips, handlers, look, width = SIZES.chat.width, edit = null) {
  const paint = paintOf(look);
  if (!paint) return div();
  const { hint, shown } = shownChips(chips, width);
  return h_flex()
    .id("chat-chips")
    .w_full()
    .flex_none()
    .h(SIZES.chat.tabs)
    .px(STRIP_PAD)
    .gap(CHIP_GAP)
    .items_center()
    .children(shown.map((chip) => chipElement(chip, paint, handlers, edit)))
    .child(addButton(paint, handlers))
    .child(div().flex_1())
    .when(hint !== null, (el) => el.child(hintElement(hint, paint)));
}
