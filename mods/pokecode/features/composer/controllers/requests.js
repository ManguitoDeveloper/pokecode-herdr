/** @import { Composer } from "../composer.js" */
import { home } from "herdr";
import { expandHome } from "../../../shared/theme/tokens.js";
import { CACHED_OPS, DEFAULT_PASTE_DIR, NOT_SENT, UNSENT_HINT } from "../composer.constants.js";
import { ask, messageOf, replyKey } from "../utils/edits.js";
import { sharesPrompts } from "../composer.model.js";
import { isEmpty, refuse, remember } from "./draft.js";
import { departed } from "./held.js";
import { noteUnanswered } from "./message-id.js";
import { stow, unpark } from "./parked.js";

/** @param {Composer} composer */
export function pasteDir(composer, props = composer.props) {
  return props.pasteDir ?? expandHome(DEFAULT_PASTE_DIR, home());
}

const holdsDraft = (draft) => Boolean(draft?.content || draft?.images?.length);

/** @param {Composer} composer */
function deliverTo(composer, props, op, note) {
  const { chat, terminal, cwd } = props;
  const occupied = () => {
    if (composer.props.chat === chat) return !isEmpty(composer);
    return holdsDraft(composer.drafts.get(chat));
  };
  return terminal.deliver(op, {
    cwd,
    own: `${pasteDir(composer, props)}/`,
    ...(note && { note }),
    ...(terminal.harness && { occupied }),
  });
}

/** @param {Composer} composer */
async function ownPrompts(composer, props, op, note) {
  const { prompts } = await deliverTo(composer, props, op, note);
  return { prompts: prompts.map(({ text }) => ({ text, at: null })) };
}

/** @param {Composer} composer */
export function request(composer, op, note, props = composer.props) {
  if (!props.terminal) return ask(props.link, op);
  if (op.op === "prompts" && !sharesPrompts(props)) return ownPrompts(composer, props, op, note);
  if (op.op === "prompts" && props.link)
    return ask(props.link, op).catch(() => deliverTo(composer, props, op, note));
  return deliverTo(composer, props, op, note);
}

/** @param {Composer} composer */
export async function reply(composer, req) {
  const key = replyKey(req);
  if (!CACHED_OPS.has(req.op)) return request(composer, req);
  if (composer.replies.has(key)) return composer.replies.get(key);
  if (!composer.inflight.has(key)) {
    const pending = request(composer, req).then((answer) => {
      composer.replies.set(key, answer);
      return answer;
    });
    pending.then(
      () => composer.inflight.delete(key),
      () => composer.inflight.delete(key)
    );
    composer.inflight.set(key, pending);
  }
  return composer.inflight.get(key);
}

/** @param {Composer} composer */
function delivered(composer, props, sent, reply) {
  if (sent === null) return;
  if (reply?.dropped) {
    giveBack(composer, props.chat, sent, NOT_SENT);
    return;
  }
  unpark(composer, props.chat);
  props.onDelivered?.();
}

/** @param {Composer} composer */
export function run(composer, op, sent, cx, { held = undefined, wake = null } = {}) {
  const props = composer.props;
  const { chat } = props;
  cx.spawn(async (task) => {
    try {
      if (wake) await wake();
      const reply = await request(composer, op, undefined, props);
      departed(composer, chat, held);
      delivered(composer, props, sent, reply);
    } catch (error) {
      noteUnanswered(composer, op, error);
      departed(composer, chat, held, error);
      const back = error?.unsent || error?.unchecked ? null : sent;
      giveBack(composer, chat, back, messageOf(error));
    }
    task.notify();
  });
}

/** @param {Composer} composer */
export function rouse(composer, cx) {
  const { chat, onWake: wake } = composer.props;
  cx.spawn(async (task) => {
    try {
      await wake();
    } catch (error) {
      refuse(composer, chat, messageOf(error));
    }
    task.notify();
  });
}

/** @param {Composer} composer */
export function send(composer, req, cx) {
  if (req.op === "open" && composer.props.onOpen) {
    composer.props.onOpen(req.args, cx);
    return;
  }
  run(composer, req, null, cx);
}

/** @param {Composer} composer */
function giveBack(composer, chat, sent, reason) {
  const shown = composer.props.chat === chat;
  const occupied = shown ? !isEmpty(composer) : holdsDraft(composer.drafts.get(chat));
  if (sent && occupied) {
    stow(composer, chat, sent);
    refuse(composer, chat, `${reason.replace(/\.?$/, ".")} ${UNSENT_HINT}`);
    return;
  }
  refuse(composer, chat, reason);
  if (!sent) return;
  if (!shown) {
    composer.drafts.set(chat, { content: sent.content, images: sent.images, error: reason });
    return;
  }
  composer.state.set_value(sent.content);
  composer.images = sent.images;
  remember(composer);
}
