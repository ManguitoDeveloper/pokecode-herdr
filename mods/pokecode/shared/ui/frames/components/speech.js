import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { BUBBLE_BORDER } from "../utils/tag-fit.js";
import { SPEECH } from "../../../theme/window-skin.js";

export const TAIL_STEP = 2;
export const TAIL_ROWS = [14, 10, 6, 4];
export const TAIL_REACH = TAIL_ROWS.length * TAIL_STEP;
export const TAIL_WIDTH = TAIL_ROWS[0];

function tailPost() {
  return div().w(TAIL_STEP).h(TAIL_STEP).bg(SPEECH.ink);
}

function tailRow(width) {
  const interior = width - TAIL_STEP * 2;
  return h_flex()
    .w(width)
    .h(TAIL_STEP)
    .child(tailPost())
    .when(interior > 0, (el) => el.child(div().w(interior).h(TAIL_STEP).bg(SPEECH.fill)))
    .child(tailPost());
}

function tailColumn(height) {
  const interior = height - TAIL_STEP * 2;
  return v_flex()
    .w(TAIL_STEP)
    .h(height)
    .child(tailPost())
    .when(interior > 0, (el) => el.child(div().w(TAIL_STEP).h(interior).bg(SPEECH.fill)))
    .child(tailPost());
}

export function speechSkin(el) {
  return el.rounded(SPEECH.radius).bg(SPEECH.fill).border(BUBBLE_BORDER).border_color(SPEECH.ink);
}

export function speechTail(place, horizontal = (el) => el.left(place.tail - TAIL_WIDTH / 2)) {
  const rows = place.below ? [...TAIL_ROWS].reverse() : TAIL_ROWS;
  return horizontal(v_flex().absolute().items_center())
    .top(place.below ? BUBBLE_BORDER - TAIL_REACH : place.height - BUBBLE_BORDER)
    .w(TAIL_WIDTH)
    .children(rows.map(tailRow));
}

export function sideTail(tail) {
  return h_flex()
    .absolute()
    .items_center()
    .left(BUBBLE_BORDER - TAIL_REACH)
    .top(tail - TAIL_WIDTH / 2)
    .h(TAIL_WIDTH)
    .children([...TAIL_ROWS].reverse().map(tailColumn));
}
