/** @import { Composer } from "./composer.js" */
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { footerHints, inFont, paintOf } from "../../shared/ui/bands.js";
import {
  BUTTON,
  CARD_GAP,
  CARD_MARGIN,
  CARD_PAD_X,
  SIDE_GAP,
} from "../../shared/ui/composer-box.js";
import { composerHints } from "../../shared/utils/hints.js";
import { SIZES } from "../../shared/theme/tokens.js";
import { stripItems } from "./components/attach/attach.model.js";
import { controls, sendButton, trailing } from "./components/controls.js";
import { inputView, popupView, statusLine, stripView } from "./components/field.js";
import { DISABLED_OPACITY } from "./composer.constants.js";
import {
  canCompose,
  canStop,
  draftOp,
  filesOf,
  ringName,
  sendBlocked,
  shellLook,
} from "./composer.model.js";
import { drop, previewsOf } from "./controllers/attachments.js";
import { inTerminal, isEmpty } from "./controllers/draft.js";
import { mirror } from "./controllers/held.js";
import { onKey } from "./controllers/keys.js";
import { sendMode, tokensOf } from "./utils/edits.js";

/** @param {Composer} composer */
export function build(composer) {
  if (composer.state === undefined || !canCompose(composer.props)) return div();
  const paint = paintOf(composer.props.look);
  if (!paint) return div();
  mirror(composer);
  const text = composer.state.value();
  const bash = shellLook(composer.props, text);
  const spans = tokensOf(composer.state);
  const files = filesOf(spans);
  const items = stripItems({
    images: composer.images,
    spans,
    info: (path) => previewsOf(composer).infoOf(path),
    text: inTerminal(composer) ? text : null,
    cwd: composer.props.cwd,
  });
  const op = draftOp(composer.props.chat, { text, images: composer.images, files });
  const reason = composer.props.terminal?.reason ?? null;
  const working = composer.props.working === true && canStop(composer.props);
  const stopping = working && isEmpty(composer) && reason === null;
  const mode = sendMode(
    stopping,
    op !== null && !sendBlocked(composer.props.meta) && reason === null
  );
  const stopped = composer.stops.get(composer.props.chat);
  const ringKey = ringName({ error: composer.error !== null, bash, focused: composer.focused });
  const input = inputView(composer, paint, reason);
  const popup = popupView(composer);
  const bottom = h_flex()
    .items_center()
    .gap(6)
    .h(BUTTON)
    .children(controls(composer, paint, bash))
    .child(div().flex_1())
    .children(trailing(composer, paint, bash));
  const side = v_flex()
    .flex_none()
    .gap(SIDE_GAP)
    .child(composer.voiceButton(paint))
    .child(sendButton(composer, paint, mode));
  const body = h_flex()
    .items_end()
    .gap(SIDE_GAP)
    .child(
      v_flex()
        .flex_1()
        .min_w_0()
        .gap(8)
        .child(input)
        .child(
          inFont(bottom, paint.fonts.body).when(reason !== null, (el) =>
            el.opacity(DISABLED_OPACITY)
          )
        )
    )
    .child(
      inFont(side, paint.fonts.body).when(reason !== null, (el) => el.opacity(DISABLED_OPACITY))
    );
  return v_flex()
    .id("composer")
    .flex_none()
    .w_full()
    .pt(8)
    .on_key_down((event, task) => onKey(composer, event, task))
    .on_modifiers_changed((event) => {
      composer.shiftHeld = event.modifiers.shift;
    })
    .on_drop((event, task) => drop(composer, event.paths, task))
    .on_size_change((size) => composer.resized(size))
    .when(items.length > 0, (el) => el.child(stripView(composer, items, paint)))
    .when(composer.error !== null, (el) => el.child(statusLine(paint, paint.t.red, composer.error)))
    .when(composer.notice !== null && composer.error === null, (el) =>
      el.child(statusLine(paint, paint.t.t2, composer.notice))
    )
    .when(stopped !== undefined && composer.error === null, (el) =>
      el.child(statusLine(paint, stopped.warn ? paint.t.amber : paint.t.t2, stopped.text))
    )
    .when(popup !== null, (el) => el.child(popup))
    .child(
      v_flex()
        .id("composer-card")
        .on_size_change((size) => composer.props.onCard?.(size.height))
        .mx(CARD_MARGIN)
        .mb(CARD_GAP)
        .rounded(SIZES.radius.input)
        .px(CARD_PAD_X)
        .pt(10)
        .pb(8)
        .gap(8)
        .bg(paint.t.input)
        .border(1)
        .border_color(paint.t[ringKey ?? "ring"])
        .child(body)
    )
    .when(composer.props.footer !== false, (el) =>
      el.child(
        footerHints(
          composerHints({
            working,
            blocked: composer.props.meta?.state === "blocked",
            readOnly: reason !== null,
            terminal: (composer.props.terminal ?? null) !== null,
          }),
          composer.props.look
        )
      )
    );
}
