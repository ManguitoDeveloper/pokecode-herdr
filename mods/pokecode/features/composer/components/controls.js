/** @import { Composer } from "../composer.js" */
import { div } from "gpui-kit";
import { TYPE } from "../../../shared/theme/tokens.js";
import {
  DISABLED_OPACITY,
  EFFORT_FALLBACK,
  MODE_FALLBACK,
  MODEL_FALLBACK,
  SEND_FILL,
  SEND_GLYPH,
  SEND_INK,
} from "../composer.constants.js";
import {
  effortLabel,
  fitLabel,
  modeWords,
  offers,
  otherName,
  pillOffReason,
} from "../composer.model.js";
import { recording } from "../controllers/draft.js";
import { stop, clickSend } from "../controllers/send.js";
import { busy, liveValue, modelText, shownValue } from "../controllers/settings.js";
import {
  actionCircle,
  actionPill,
  chevron,
  circle,
  circleBase,
  clockPill,
  glyphPill,
  pillBase,
} from "./pills.js";

/** @param {Composer} composer */
export function controls(composer, paint, bash) {
  if (bash)
    return [pillBase("composer-shell", paint).text_color(paint.t.amber).child("! Shell command")];
  const slash = offers(composer.props, "slash")
    ? [glyphPill("composer-slash", "/", paint, (_event, cx) => composer.insertAtStart("/", cx))]
    : [];
  return [
    ...slash,
    clockPill("composer-prompts", paint, (_event, cx) => composer.openPicker("prompt", cx)),
  ];
}

function talkTip(props) {
  const name = otherName(props);
  if (name === null) return undefined;
  return `Talk to ${name}`;
}

/** @param {Composer} composer */
export function voiceButton(composer, paint) {
  const onPress = (_event, cx) => {
    composer.voice.press(cx);
    if (recording(composer)) {
      composer.meterFocus.focus();
      return;
    }
    composer.state.focus();
  };
  const reason = composer.props.terminal?.reason ?? null;
  return composer.voice.button(paint, {
    action: actionCircle,
    base: circleBase,
    onPress,
    disabled: Boolean(reason),
    reason,
    tooltip: talkTip(composer.props),
  });
}

/** @param {Composer} composer */
function menuPill(composer, field, label, paint, full = label) {
  const id = `composer-${field}`;
  const off = pillOffReason(field, {
    terminal: composer.props.terminal,
    busy: busy(composer, field),
  });
  const open = composer.popup?.owns === true && composer.popup.kind === field;
  const onClick = (_event, cx) => composer.openPicker(field, cx);
  const pill =
    off === null
      ? actionPill(id, paint, onClick)
      : pillBase(id, paint).opacity(DISABLED_OPACITY).tooltip(off);
  const named = full !== label;
  return pill
    .when(named, (el) => el.accessibility_label(full))
    .when(named && off === null, (el) => el.tooltip(full))
    .when(open, (el) => el.bg(paint.t.selected).text_color(paint.t.t1))
    .child(div().min_w_0().truncate().whitespace_nowrap().child(fitLabel(label)))
    .child(chevron(paint));
}

/** @param {Composer} composer */
function modelPills(composer, paint) {
  if (!offers(composer.props, "model")) return [];
  return [
    menuPill(composer, "model", modelText(composer) ?? MODEL_FALLBACK, paint),
    menuPill(
      composer,
      "effort",
      shownValue(composer, "effort") ?? effortLabel(composer.props.meta?.effort) ?? EFFORT_FALLBACK,
      paint
    ),
  ];
}

/** @param {Composer} composer */
function modePills(composer, paint) {
  if (!offers(composer.props, "mode")) return [];
  const { short, full } = modeWords(composer.props, liveValue(composer, "mode"));
  return [menuPill(composer, "mode", short ?? MODE_FALLBACK, paint, full ?? MODE_FALLBACK)];
}

/** @param {Composer} composer */
export function trailing(composer, paint, bash) {
  if (bash) return [];
  return [...modelPills(composer, paint), ...modePills(composer, paint)];
}

/** @param {Composer} composer */
export function sendButton(composer, paint, mode) {
  const onClick = (_event, cx) => {
    if (mode === "stop") stop(composer, cx);
    if (mode === "send") clickSend(composer, cx);
  };
  return circle("composer-send")
    .bg(paint.t[SEND_FILL[mode]])
    .text_size(TYPE.body.composer)
    .text_color(paint.t[SEND_INK[mode]])
    .when(mode !== "off", (el) => el.cursor_pointer().on_click(onClick))
    .child(SEND_GLYPH[mode]);
}
