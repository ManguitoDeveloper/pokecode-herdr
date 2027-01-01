import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { MOTION, SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { textOf } from "../../../shared/ui/text.js";
import {
  CARD_PAD,
  CARD_TEXT_WIDTH,
  READING_PAD,
  SKELETON_RANGE,
  SKELETON_ROWS,
} from "../chat.constants.js";
import { pulsing } from "../../../shared/ui/pulse.js";
import { ITEM_GAP } from "./cards.js";
import { textButton } from "./buttons.js";

const PRESS_KEYS = new Set(["enter", "space"]);

function reachable(paint, action) {
  const button = textButton(paint, action);
  if (action.disabled) return button;
  return button.tab_stop(true).on_key_down((event, cx) => {
    if (!PRESS_KEYS.has(event.keystroke ?? event.key)) return;
    cx.stop_propagation();
    action.press(cx);
  });
}

export function stateCard(paint, { art = null, title, text = null, actions = [] }) {
  const { t, fonts } = paint;
  return v_flex()
    .flex_1()
    .min_h_0()
    .items_center()
    .justify_center()
    .gap(10)
    .p(CARD_PAD)
    .when(art !== null, (el) => el.child(art))
    .child(textOf(fonts, "pixel", TYPE.pixel.label, t.t1, title).text_center())
    .when(text !== null, (el) =>
      el.child(
        textOf(fonts, "body", TYPE.body.name, t.t2, text).max_w(CARD_TEXT_WIDTH).text_center()
      )
    )
    .when(actions.length > 0, (el) =>
      el.child(
        h_flex()
          .flex_wrap()
          .justify_center()
          .gap(8)
          .pt(4)
          .children(actions.map((action) => reachable(paint, action)))
      )
    );
}

export function skeleton(paint) {
  const { t } = paint;
  const rows = SKELETON_ROWS.map((height, index) =>
    div().id(`chat-skeleton-${index}`).w_full().h(height).rounded(SIZES.radius.row).bg(t.raise)
  );
  const [from, to] = SKELETON_RANGE;
  return v_flex()
    .id("chat-skeleton")
    .flex_1()
    .min_h_0()
    .px(READING_PAD.x)
    .py(READING_PAD.y + 8)
    .gap(ITEM_GAP)
    .when(!paint.reduceMotion, (el) => pulsing(el, { from, to, period: MOTION.pulseMs }))
    .children(rows);
}
