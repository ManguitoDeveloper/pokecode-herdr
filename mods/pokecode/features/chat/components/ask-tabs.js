import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { glyph, inFont } from "../../../shared/ui/bands.js";
import { SIZES, TYPE, withAlpha } from "../../../shared/theme/tokens.js";

const GAP = 6;
const PAD_X = 8;
const PAD_Y = 3;
const CHECK = 10;
const IDLE = 0.65;

function tab({ header, answered, current, press }, index, paint) {
  const ink = paint.t.skinInk;
  return h_flex()
    .id(`ask-tab-${index}`)
    .role("tab")
    .accessibility_label(answered ? `${header}, answered` : header)
    .aria_selected(current)
    .flex_none()
    .items_center()
    .gap(4)
    .px(PAD_X)
    .py(PAD_Y)
    .rounded(SIZES.radius.skin)
    .border(1)
    .border_color(current ? ink : withAlpha(ink, 0))
    .bg(paint.t.skinWell)
    .when(!current, (el) => el.opacity(IDLE))
    .cursor_pointer()
    .on_click((_event, cx) => press(index, cx))
    .when(answered, (el) => el.child(glyph("check", [CHECK, CHECK], ink)))
    .child(
      inFont(div(), paint.fonts.pixel).text_size(TYPE.pixel.card).text_color(ink).child(header)
    );
}

export function pageTabs({ headers, answered, page, press }, paint) {
  return [
    h_flex()
      .id("ask-tabs")
      .w_full()
      .flex_wrap()
      .gap(GAP)
      .children(
        headers.map((header, at) =>
          tab({ header, answered: answered[at], current: at === page, press }, at, paint)
        )
      ),
  ];
}

function noteLine(note, paint) {
  return inFont(div(), paint.fonts.body)
    .id("ask-note")
    .w_full()
    .text_size(TYPE.body.meta)
    .text_color(paint.t.skinInk)
    .font_semibold()
    .child(note);
}

export const withNote = (make) => (state, paint, handlers) => {
  const rows = make(state, paint, handlers);
  if (typeof state.note !== "string" || state.note === "") return rows;
  return [...rows, noteLine(state.note, paint)];
};
