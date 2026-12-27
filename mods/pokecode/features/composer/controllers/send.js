/** @import { Composer } from "../composer.js" */
import {
  canCompose,
  canStop,
  draftOp,
  enterBefore,
  filesOf,
  interruptOp,
  isNewlineGrowth,
  onEnter,
  sendBlocked,
} from "../composer.model.js";
import { contentOf, enterEvent, tokensOf } from "../utils/edits.js";
import { insertNewline, remember, restore } from "./draft.js";
import { departing } from "./held.js";
import { syncTrigger } from "./popup-link.js";
import { popupKeyHandled } from "./picks.js";
import { run } from "./requests.js";

/** @param {Composer} composer */
export function stop(composer, cx) {
  if (!canStop(composer.props)) return;
  run(composer, interruptOp(composer.props.chat), null, cx);
}

/** @param {Composer} composer */
function dispatch(composer, text, before, cx) {
  if (!canCompose(composer.props) || sendBlocked(composer.props.meta)) return false;
  if (composer.props.terminal?.reason) return false;
  const files = filesOf(tokensOf(composer.state));
  const op = draftOp(composer.props.chat, {
    text,
    images: composer.images.map((item) => item.path),
    files,
  });
  if (op === null) return false;
  const sent = { content: before.content ?? before.text, images: composer.images };
  const held = departing(composer);
  composer.error = null;
  composer.state.set_value("");
  composer.images = [];
  composer.history = { index: -1, stash: null };
  composer.prompts = null;
  remember(composer);
  syncTrigger(composer, cx);
  run(composer, op, sent, cx, held);
  composer.props.onSent?.();
  cx.notify();
  return true;
}

/** @param {Composer} composer */
export function clickSend(composer, cx) {
  const text = composer.state.value();
  if (!dispatch(composer, text, { text, content: contentOf(composer.state) }, cx)) cx.notify();
}

/** @param {Composer} composer */
export function runEnter(composer, event, cx, popupAsked = false) {
  const after = composer.state.value();
  const before = enterBefore(composer.track, after);
  const result = onEnter({ shift: event.shift || composer.shiftHeld }, before.text, after);
  if (result.insertNewline) {
    insertNewline(composer, cx);
    return;
  }
  if (!result.send) return;
  if (isNewlineGrowth(before.text, after)) restore(composer, before);
  if (!popupAsked && popupKeyHandled(composer, enterEvent(event.secondary), cx)) return;
  dispatch(composer, result.text, before, cx);
}
