import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spritePath, uiPath } from "../assets/assets.js";
import { SIZES, TYPE, withAlpha } from "../theme/tokens.js";
import { cursor, inFont } from "./bands.js";

const OWN_ICONS = new Set([
  "team",
  "map",
  "trainer",
  "camp",
  "home",
  "files",
  "changes",
  "gallery",
  "prs",
  "containers",
  "radio",
  "chat",
  "terminal",
]);

export const ROW_PAD_X = 4;
export const ROW_GAP = 4;
const DIVIDER_GAP = 4;

const STEPS = { up: -1, down: 1 };

export function moveCursor(index, key, count) {
  const step = STEPS[key];
  if (step === undefined || count <= 0) return index;
  return (((index + step) % count) + count) % count;
}

export const hasOwnIcon = (name) => OWN_ICONS.has(name);

export function iconFile(name) {
  if (hasOwnIcon(name)) return uiPath("icons", `${name}@half.png`);
  return spritePath("icons", `${name}@half.png`);
}

export function menuRow({ id, selected, look, onHover, onClick }, paint) {
  const ring = withAlpha(paint.t.selectedRing, 0);
  return h_flex()
    .id(id)
    .flex_none()
    .h(SIZES.startMenu.row)
    .px(ROW_PAD_X)
    .gap(ROW_GAP)
    .items_center()
    .cursor_pointer()
    .rounded(SIZES.radius.control)
    .border(1)
    .border_color(selected ? paint.t.selectedRing : ring)
    .when(selected, (el) => el.bg(paint.t.selected))
    .hover((el) => el.bg(paint.t.selected).border_color(paint.t.selectedRing))
    .on_hover((hovered, cx) => {
      if (hovered) onHover(hovered, cx);
    })
    .on_click(onClick)
    .child(cursor(selected, paint.reduceMotion, look));
}

export function menuLabel(label, paint) {
  return inFont(div(), paint.fonts.pixel)
    .flex_1()
    .truncate()
    .text_size(TYPE.pixel.menu)
    .text_color(paint.t.t1)
    .child(label);
}

export function divider(paint) {
  return div().flex_none().h(1).mx(ROW_PAD_X).my(DIVIDER_GAP).bg(paint.t.hairline);
}
