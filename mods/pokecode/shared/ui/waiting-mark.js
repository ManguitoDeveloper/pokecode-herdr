import { div } from "gpui-kit";
import { SIZES, TYPE } from "../theme/tokens.js";
import { inFont } from "./bands.js";

const MARK = 12;

export const waitingName = (name, waiting) => (waiting ? `${name}, waiting for you` : name);

export function waitingMark(paint) {
  return inFont(div(), paint.fonts.pixel)
    .flex_none()
    .size(MARK)
    .flex()
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.chip)
    .bg(paint.t.red)
    .text_size(TYPE.pixel.card)
    .text_color(paint.t.onAccent)
    .child("!");
}
