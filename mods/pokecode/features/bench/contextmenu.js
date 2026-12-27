import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { menuGroups } from "./refs.js";
import { menuSurface, pressed, typed } from "./chrome.js";

const MENU_WIDTH = 212;
const MENU_ROW = 26;
const MENU_EDGE = 4;
export const MENU_GRACE_MS = 200;

const OPEN_KEYS = new Set(["f10"]);
const MENU_KEYS = new Set(["menu", "contextmenu", "context_menu", "apps"]);
const ROW_RADIUS = 6;
const DISABLED_OPACITY = 0.4;

export function isMenuKey(event) {
  const stroke = event?.keystroke;
  if (stroke === "shift-f10") return true;
  if (OPEN_KEYS.has(stroke) && event?.modifiers?.shift === true) return true;
  return MENU_KEYS.has(event?.key) || MENU_KEYS.has(stroke);
}

export function placeMenu(point) {
  return { x: Math.max(point.x, MENU_EDGE), y: Math.max(point.y, MENU_EDGE) };
}

export function firstEnabled(entries) {
  const index = entries.findIndex((entry) => entry.disabled !== true);
  if (index < 0) return 0;
  return index;
}

/** @public */
export function stepIndex(entries, index, step) {
  const count = entries.length;
  if (count === 0) return 0;
  let next = index;
  for (let tries = 0; tries < count; tries += 1) {
    next = (next + step + count) % count;
    if (entries[next].disabled !== true) return next;
  }
  return index;
}

function lastEnabled(entries) {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    if (entries[index].disabled !== true) return index;
  }
  return 0;
}

const KEY_STEPS = {
  up: (entries, index) => ({ index: stepIndex(entries, index, -1), action: null }),
  down: (entries, index) => ({ index: stepIndex(entries, index, 1), action: null }),
  home: (entries) => ({ index: firstEnabled(entries), action: null }),
  end: (entries) => ({ index: lastEnabled(entries), action: null }),
  enter: (_entries, index) => ({ index, action: "pick" }),
  space: (_entries, index) => ({ index, action: "pick" }),
  escape: (_entries, index) => ({ index, action: "close" }),
  tab: (_entries, index) => ({ index, action: "close" }),
};

export function menuKey(entries, index, key) {
  const step = KEY_STEPS[key];
  if (step === undefined || entries.length === 0) return { handled: false, index, action: null };
  const outcome = step(entries, index);
  if (outcome.action === "pick" && entries[index]?.disabled === true)
    return { handled: true, index, action: null };
  return { handled: true, ...outcome };
}

function menuRow(tokens, fonts, entry, active, handlers) {
  const row = div()
    .id(`context-row-${entry.id}`)
    .h(MENU_ROW)
    .px(8)
    .flex()
    .items_center()
    .rounded(ROW_RADIUS)
    .when(active && entry.disabled !== true, (el) =>
      el.bg(tokens.selected).border(1).border_color(tokens.selectedRing)
    )
    .child(typed(div(), fonts.body, 12.5, tokens.t1).truncate().child(entry.label));
  if (entry.disabled === true) return row.opacity(DISABLED_OPACITY);
  return row
    .cursor_pointer()
    .on_hover((hovered, cx) => {
      if (hovered) handlers.onHover(entry, cx);
    })
    .on_mouse_down(
      "left",
      pressed((_event, cx) => handlers.onPick(entry, cx))
    );
}

function separator(tokens, key) {
  return div().id(`context-sep-${key}`).h(1).mx(6).my(4).bg(tokens.hairline);
}

export function contextMenu(tokens, fonts, spec) {
  const { entries, index, handle, handlers, paint } = spec;
  const menu = menuSurface(v_flex().id("context-menu").w(MENU_WIDTH), tokens, paint)
    .shadow_lg()
    .track_focus(handle)
    .on_key_down((event, cx) => handlers.onKey(event, cx))
    .on_mouse_down_out((_event, cx) => handlers.onDismiss(cx));
  menuGroups(entries).forEach(({ entries: group }, at) => {
    if (at > 0) menu.child(separator(tokens, at));
    for (const entry of group)
      menu.child(menuRow(tokens, fonts, entry, entries.indexOf(entry) === index, handlers));
  });
  return menu;
}
