/** @import { Composer } from "../composer.js" */
import { NOT_RESENT, OTHER_CHAT, CANNOT_SEND } from "../composer.constants.js";
import { draftOp, filesOf } from "../composer.model.js";
import { tokensOf } from "../utils/edits.js";
import { keepId } from "./message-id.js";
import { clickSend } from "./send.js";

/** @param {Record<string, any>} args */
const sameMessage = ({ chat, text, images, files, command }) =>
  JSON.stringify([chat, text, images, files, command]);

/** @param {Composer} composer */
function boxDraft(composer) {
  return draftOp(composer.props.chat, {
    text: composer.state.value(),
    images: composer.images.map((item) => item.path),
    files: filesOf(tokensOf(composer.state)),
  });
}

/** @param {Composer} composer */
function refusal(composer, chat, same) {
  if (composer.props.chat !== chat) return OTHER_CHAT;
  return same() ? null : NOT_RESENT;
}

/** @param {Composer} composer */
function sendHeld(composer, reason, cx) {
  if (reason === null && clickSend(composer, cx, true)) return true;
  composer.error = reason ?? CANNOT_SEND;
  cx.notify();
  return false;
}

/** @param {Composer} composer */
const unchanged = (composer, op, args) => () => {
  const draft = boxDraft(composer);
  return draft?.op === op && sameMessage(draft.args) === sameMessage(args);
};

/** @param {Composer} composer */
function again(composer, cx, { op, args, sent }) {
  const reason = refusal(composer, args.chat, unchanged(composer, op, args));
  if (reason === null) keepId(composer, args);
  if (sendHeld(composer, reason, cx)) sent();
}

/** @param {Composer} composer */
function anyway(composer, cx, { chat, args }) {
  const reason = refusal(composer, chat, unchanged(composer, "send", args));
  sendHeld(composer, reason, cx);
}

export const RESENDS = { "send-again": again, "send-anyway": anyway };
