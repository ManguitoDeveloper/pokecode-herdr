import { h_flex } from "gpui-base";
import { inFont } from "../../../shared/ui/bands.js";
import { mascotImage } from "../../../shared/ui/mascot/mascot.js";
import { TYPE } from "../../../shared/theme/tokens.js";
import { GAP, chip, muted, pixel, small } from "./ask-text.js";
import { heldPosition } from "./held-card.js";

function positionNote(state, text, paint) {
  return inFont(h_flex(), paint.fonts.small)
    .id(`ask-${state.ask.id}-position`)
    .role("status")
    .accessibility_label(text)
    .flex_none()
    .child(small(text, paint).whitespace_nowrap());
}

export function cardHead(state, paint, destructive) {
  const position = heldPosition(state);
  return h_flex()
    .w_full()
    .flex_none()
    .items_center()
    .gap(GAP)
    .child(mascotImage(state.mascot, "small").flex_none())
    .child(
      pixel(state.ask.title ?? "", TYPE.pixel.label, paint)
        .flex_1()
        .min_w_0()
    )
    .when(position !== null, (el) => el.child(positionNote(state, position, paint)))
    .when(destructive, (el) => el.child(chip("Destructive", paint)))
    .when(state.sending === true, (el) =>
      el.child(pixel("Sending…", TYPE.pixel.card, paint, muted(paint)))
    )
    .when((state.total ?? 1) > 1, (el) =>
      el.child(chip(`${state.at ?? 1} of ${state.total}`, paint))
    );
}
