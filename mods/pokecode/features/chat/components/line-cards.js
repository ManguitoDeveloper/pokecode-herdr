/** @import { Chat } from "../chat.js" */
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { textOf } from "../../../shared/ui/text.js";
import { TYPE } from "../../../shared/theme/tokens.js";
import { COPY } from "../chat.constants.js";
import { HELD_LINE_ACTIONS } from "../utils/held-copy.js";
import { dropHeldLine, keepHeldText } from "../controllers/held.js";
import { textButton } from "./buttons.js";

const GAP = 8;
const PAD = 4;

/** @param {Chat} chat */
function keyed(chat, buttons, at, escape) {
  const step = () => chat.heldFocus?.[(at + 1) % buttons.length]?.focus();
  const run = {
    enter: buttons[at].press,
    space: buttons[at].press,
    escape,
    left: step,
    right: step,
    up: step,
    down: step,
  };
  return (event, cx) => {
    const key = event.keystroke ?? event.key;
    if (!Object.hasOwn(run, key) || run[key] === null) return;
    run[key](cx);
    cx.stop_propagation();
  };
}

/** @param {Chat} chat */
function lineCard(chat, paint, { id, text, buttons, escape = null }) {
  const { t, fonts } = paint;
  return v_flex()
    .id(id)
    .w_full()
    .flex_none()
    .gap(PAD)
    .px(PAD)
    .child(
      div()
        .id(`${id}-status`)
        .role("status")
        .accessibility_label(text)
        .child(textOf(fonts, "body", TYPE.body.name, t.amber, text))
    )
    .child(
      h_flex()
        .w_full()
        .flex_wrap()
        .gap(GAP)
        .children(
          buttons.map(({ id: buttonId, label, press }, at) =>
            textButton(paint, { id: buttonId, label, press })
              .when(Boolean(chat.heldFocus), (el) => el.track_focus(chat.heldFocus[at]))
              .tab_stop(true)
              .on_key_down(keyed(chat, buttons, at, escape))
          )
        )
    );
}

/** @param {Chat} chat */
function buttonsOf(chat, line) {
  const keep = { id: "chat-held-keep", label: HELD_LINE_ACTIONS.keep, run: keepHeldText };
  const dismiss = { id: "chat-held-dismiss", label: HELD_LINE_ACTIONS.dismiss, run: dropHeldLine };
  return (line.typed ? [keep, dismiss] : [dismiss]).map((button) => ({
    ...button,
    press: (cx) => button.run(chat, line, cx),
  }));
}

/** @param {Chat} chat */
export function heldLine(chat, line, paint) {
  return lineCard(chat, paint, {
    id: "chat-held-line",
    text: line.text,
    buttons: buttonsOf(chat, line),
    escape: line.typed
      ? (cx) => chat.props.handlers?.focusComposer?.(cx)
      : (cx) => dropHeldLine(chat, line, cx),
  });
}

/** @param {Chat} chat */
export function lostLine(chat, lost, paint) {
  const again = {
    id: "chat-lost-again",
    label: COPY.lostAnswer.again,
    press: (cx) => chat.props.handlers?.keepText?.(lost.question, cx),
  };
  return lineCard(chat, paint, {
    id: "chat-lost-line",
    text: lost.text,
    buttons: lost.question === null ? [] : [again],
  });
}
