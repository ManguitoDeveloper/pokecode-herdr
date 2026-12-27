/** @import { Composer } from "../composer.js" */
import { div } from "gpui-kit";
import { Textarea, v_flex } from "gpui-base";
import { inFont } from "../../../shared/ui/bands.js";
import { CARD_GAP, CARD_MARGIN, meterWidth } from "../../../shared/ui/composer-box.js";
import { TYPE } from "../../../shared/theme/tokens.js";
import { PLACEHOLDER, PLACEHOLDER_HEIGHT } from "../composer.constants.js";
import { otherName, tokenTip } from "../composer.model.js";
import { hoverFrom } from "../controllers/attachments.js";
import { isEmpty, recording } from "../controllers/draft.js";
import { popupContext } from "../controllers/popup-items.js";
import { dismiss } from "../controllers/popup-link.js";
import { onPopupAction, pick, textPopup } from "../controllers/picks.js";
import { suggestion } from "../controllers/text.js";
import { barsFor } from "./voice/components/meter.js";
import { POPUP_CHORDS, POPUP_CONTEXT, popupAction } from "./popups/utils/keys.js";
import { renderPopup } from "./popups/popups.js";
import { fitStrip } from "./attach/attach.model.js";
import { attachStrip, tagView } from "./attach/attach.view.js";

export function statusLine(paint, ink, text) {
  return inFont(div(), paint.fonts.body)
    .px(CARD_MARGIN + 4)
    .pb(6)
    .text_size(TYPE.body.meta)
    .text_color(ink)
    .child(text);
}

/** @param {Composer} composer */
export function popupView(composer) {
  const popup = composer.popup;
  if (popup === null) return null;
  const handlers = {
    pick: (row, cx) => pick(composer, row, cx),
    change: (nav, cx) => {
      popup.nav = nav;
      cx.notify();
    },
    close: (cx) => dismiss(composer, cx),
  };
  const state = {
    items: popup.items,
    nav: popup.nav,
    context: popupContext(composer, popup),
    loading: popup.loading,
    failed: popup.failed,
    look: composer.props.look,
    focus: popup.owns ? composer.pickerFocus : null,
  };
  return div()
    .px(CARD_MARGIN)
    .pb(CARD_GAP)
    .child(renderPopup(popup.kind, state, handlers));
}

/** @param {Composer} composer */
export function stripView(composer, items, paint) {
  const width = composer.size === null ? null : composer.size.width - 2 * CARD_MARGIN;
  return attachStrip({
    ...fitStrip(items, width),
    hover: composer.hover,
    paint,
    handlers: composer.stripHandlers,
  });
}

/** @param {Composer} composer */
function meterView(composer, paint) {
  return composer.voice
    .meterRow(paint, barsFor(meterWidth(composer.size?.width)))
    .id("composer-meter")
    .track_focus(composer.meterFocus);
}

function placeholderOf(props) {
  const name = otherName(props);
  if (name === null) return PLACEHOLDER;
  return `Message ${name}…`;
}

/** @param {Composer} composer */
function placeholderView(composer, paint) {
  return inFont(div(), paint.fonts.body)
    .id("composer-placeholder")
    .absolute()
    .left(0)
    .top(0)
    .w_full()
    .truncate()
    .text_size(TYPE.body.composer)
    .text_color(paint.t.t3)
    .child(suggestion(composer) ?? placeholderOf(composer.props));
}

/** @param {Composer} composer */
function keyed(composer, field) {
  const bound = POPUP_CHORDS.reduce(
    (el, chord) =>
      el.on_action(popupAction(chord), (_event, cx) => onPopupAction(composer, chord, cx)),
    field
  );
  return bound.when(textPopup(composer), (el) => el.key_context(POPUP_CONTEXT));
}

/** @param {Composer} composer */
export function inputView(composer, paint, reason) {
  if (recording(composer)) return meterView(composer, paint);
  if (reason === null || !isEmpty(composer)) {
    const field = inFont(Textarea.new(composer.state), paint.fonts.body)
      .w_full()
      .text_size(TYPE.body.composer)
      .text_color(paint.t.t1)
      .token((token) =>
        tagView(paint, composer.hover, token, (id) => tokenTip(id, composer.props.cwd))
      )
      .on_token_hover((event, cx) => hoverFrom(composer, event.token.id, event.hovered, cx));
    const typed = keyed(composer, div().id("composer-field").relative().w_full())
      .child(field)
      .when(composer.state.value() === "", (el) => el.child(placeholderView(composer, paint)));
    if (reason === null) return typed;
    return v_flex().gap(4).w_full().child(typed).child(reasonView(paint, reason));
  }
  return reasonView(paint, reason);
}

function reasonView(paint, reason) {
  return inFont(div(), paint.fonts.body)
    .id("composer-disabled")
    .w_full()
    .min_h(PLACEHOLDER_HEIGHT)
    .text_size(TYPE.body.composer)
    .text_color(paint.t.t3)
    .child(reason);
}
