/** @import { Composer } from "../composer.js" */
import {
  canCompose,
  canStop,
  draftOp,
  enterBefore,
  filesOf,
  interruptOp,
  isAsleep,
  isNewlineGrowth,
  onEnter,
  sendBlocked,
} from "../composer.model.js";
import { contentOf, enterEvent, replyKey, tokensOf } from "../utils/edits.js";
import { offersCommand, screenCommand } from "../utils/screen-command.js";
import { popupRequest } from "../components/popups/popups.js";
import { insertNewline, remember, restore } from "./draft.js";
import { departing } from "./held.js";
import { stampMessage } from "./message-id.js";
import { dismiss, syncTrigger } from "./popup-link.js";
import { park } from "./parked.js";
import { popupKeyHandled } from "./picks.js";
import { reply, rouse, run } from "./requests.js";
import { scope } from "./settings.js";

/** @param {Composer} composer */
export function stop(composer, cx) {
  if (!canStop(composer.props)) return;
  run(composer, interruptOp(composer.props.chat), null, cx);
}

/** @param {Composer} composer */
function needsScreen(composer, op, cx, anyway) {
  if (anyway || composer.props.terminal || op.op !== "send") return false;
  const command = screenCommand(op.args.text);
  if (command === null) return false;
  const list = popupRequest("slash", scope(composer));
  if (offersCommand(composer.replies.get(replyKey(list)), command)) return false;
  reply(composer, list).catch(() => null);
  composer.props.onScreenCommand?.(command, op.args);
  dismiss(composer, cx);
  return true;
}

/** @param {Composer} composer */
function dispatch(composer, text, before, cx, anyway = false) {
  if (!canCompose(composer.props) || sendBlocked(composer.props.meta)) return false;
  if (composer.props.terminal?.reason) return false;
  const files = filesOf(tokensOf(composer.state));
  const draft = draftOp(composer.props.chat, {
    text,
    images: composer.images.map((item) => item.path),
    files,
  });
  const asleep = !composer.props.terminal && isAsleep(composer.props.meta);
  const wake = asleep ? composer.props.onWake : null;
  if (draft === null) {
    if (wake) rouse(composer, cx);
    return false;
  }
  if (needsScreen(composer, draft, cx, anyway)) return true;
  const op = composer.props.terminal ? draft : stampMessage(composer, draft);
  const sent = { content: before.content ?? before.text, images: composer.images };
  const held = departing(composer);
  composer.error = null;
  composer.state.set_value("");
  composer.images = [];
  if (composer.history.index !== -1) park(composer);
  composer.history = { index: -1, stash: null };
  composer.prompts = null;
  remember(composer);
  syncTrigger(composer, cx);
  run(composer, op, sent, cx, { held, wake });
  composer.props.onSent?.();
  cx.notify();
  return true;
}

/** @param {Composer} composer */
export function clickSend(composer, cx, anyway = false) {
  const text = composer.state.value();
  const before = { text, content: contentOf(composer.state) };
  const taken = dispatch(composer, text, before, cx, anyway);
  if (!taken) cx.notify();
  return taken;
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
