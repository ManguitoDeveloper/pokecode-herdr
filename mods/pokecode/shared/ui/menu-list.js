/**
 * @import { Context, FocusHandle, KeyEvent } from "gpui-kit"
 * @import { paintOf } from "./bands.js"
 * @typedef {NonNullable<ReturnType<typeof paintOf>>} Paint
 * @typedef {{ id: string, label: string }} MenuItem
 * @typedef {{
 *   id: string,
 *   paint: Paint,
 *   look: Parameters<typeof paintOf>[0],
 *   focus: FocusHandle,
 *   onPick: (item: MenuItem, cx: Context) => void,
 *   onKey: (event: KeyEvent, cx: Context) => void,
 *   onDismiss: (cx: Context) => void,
 * }} MenuCallbacks
 */
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { SIZES, TYPE, glassFill } from "../theme/tokens.js";
import { cursor, inFont } from "./bands.js";
import { menuLayer } from "./menu-layer.js";

const MENU_WIDTH = 176;
const MENU_ROW = 26;
const MENU_PAD = 4;
const ITEM_GAP = 8;
const CARD_GAP = 2;

function listItem(spec, item, active) {
  const { id, paint, look, onPick } = spec;
  const { t } = paint;
  return h_flex()
    .id(`${id}-${item.id}`)
    .flex_none()
    .h(MENU_ROW)
    .px(ITEM_GAP)
    .gap(ITEM_GAP)
    .items_center()
    .rounded(SIZES.radius.control)
    .cursor_pointer()
    .when(active, (el) => el.bg(t.hover))
    .hover((s) => s.bg(t.hover))
    .on_click((_event, cx) => {
      cx.stop_propagation();
      onPick(item, cx);
    })
    .child(cursor(active, paint.reduceMotion, look))
    .child(
      inFont(div(), paint.fonts.pixel)
        .text_size(TYPE.pixel.footer)
        .text_color(t.t1)
        .whitespace_nowrap()
        .child(item.label)
    );
}

/** @param {MenuCallbacks & { items: MenuItem[], index: number }} spec */
export function menuList(spec) {
  const { id, items, index, paint, focus, onKey, onDismiss } = spec;
  return v_flex()
    .id(id)
    .w(MENU_WIDTH)
    .p(MENU_PAD)
    .gap(CARD_GAP)
    .rounded(SIZES.radius.control)
    .bg(glassFill(paint.t.glassPill, "solid"))
    .border(1)
    .border_color(paint.t.keyline)
    .shadow_lg()
    .track_focus(focus)
    .on_key_down((event, cx) => onKey(event, cx))
    .on_mouse_down_out((_event, cx) => onDismiss(cx))
    .children(items.map((item, at) => listItem(spec, item, at === index)));
}

/**
 * @param {MenuCallbacks & {
 *   menu: { at: { x: number, y: number }, items: MenuItem[], index: number },
 *   origin?: { x: number, y: number },
 * }} spec
 */
export function menuPopup({ menu, origin, ...spec }) {
  return menuLayer({
    id: spec.id,
    at: menu.at,
    origin,
    content: menuList({ ...spec, id: `${spec.id}-list`, items: menu.items, index: menu.index }),
  });
}
