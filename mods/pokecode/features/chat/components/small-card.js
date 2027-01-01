import { h_flex, v_flex } from "gpui-base";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { HELD_COPY } from "../utils/held-copy.js";
import { rowShell } from "./ask-row.js";
import { GAP, body, ink, pixel } from "./ask-text.js";

const PAD_X = 8;
const PAD_Y = 3;
const LINE = "18px";

const row = (key, label, action) => ({
  key,
  label,
  action,
  guarded: true,
  zone: "controls",
});

export function smallRows(state) {
  const deny = { type: "answer", payload: { ask: state.ask.id, decision: "deny" } };
  return [
    row("deny", HELD_COPY.refuse, deny),
    row("terminal", HELD_COPY.terminal, { type: "engine", key: "terminal" }),
  ];
}

export function smallBody(state, paint, { rows, handlers, ready }) {
  const words = v_flex()
    .flex_1()
    .min_w_0()
    .child(
      pixel(state.ask.title ?? "", TYPE.pixel.label, paint)
        .line_height(LINE)
        .truncate()
    )
    .child(body(HELD_COPY.small, TYPE.body.name, paint).line_height(LINE).truncate());
  return h_flex()
    .w_full()
    .flex_none()
    .items_center()
    .gap(GAP)
    .px(PAD_X)
    .py(PAD_Y)
    .rounded(SIZES.radius.skin)
    .border(1)
    .border_color(ink(paint))
    .bg(paint.t.skinFill)
    .child(words)
    .children(
      rows.map((entry) =>
        rowShell(entry, state, handlers, paint, ready)
          .w_auto()
          .child(pixel(entry.label, TYPE.pixel.label, paint))
      )
    );
}
