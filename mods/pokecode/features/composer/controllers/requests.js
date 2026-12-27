/** @import { Composer } from "../composer.js" */
import { home } from "herdr";
import { expandHome } from "../../../shared/theme/tokens.js";
import { CACHED_OPS, DEFAULT_PASTE_DIR } from "../composer.constants.js";
import { ask, messageOf, replyKey } from "../utils/edits.js";
import { sharesPrompts } from "../composer.model.js";
import { isEmpty, remember } from "./draft.js";
import { departed } from "./held.js";

/** @param {Composer} composer */
export function pasteDir(composer) {
  return composer.props.pasteDir ?? expandHome(DEFAULT_PASTE_DIR, home());
}

const holdsDraft = (draft) => Boolean(draft?.content || draft?.images?.length);

/** @param {Composer} composer */
function deliverTo(composer, op, note) {
  const { chat, terminal, cwd } = composer.props;
  const occupied = () => {
    if (composer.props.chat === chat) return !isEmpty(composer);
    return holdsDraft(composer.drafts.get(chat));
  };
  return terminal.deliver(op, {
    cwd,
    own: `${pasteDir(composer)}/`,
    ...(note && { note }),
    ...(terminal.harness && { occupied }),
  });
}

/** @param {Composer} composer */
async function ownPrompts(composer, op, note) {
  const { prompts } = await deliverTo(composer, op, note);
  return { prompts: prompts.map(({ text }) => ({ text, at: null })) };
}

/** @param {Composer} composer */
export function request(composer, op, note) {
  if (!composer.props.terminal) return ask(composer.props.link, op);
  if (op.op === "prompts" && !sharesPrompts(composer.props)) return ownPrompts(composer, op, note);
  if (op.op === "prompts" && composer.props.link)
    return ask(composer.props.link, op).catch(() => deliverTo(composer, op, note));
  return deliverTo(composer, op, note);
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
export function run(composer, op, sent, cx, held = undefined) {
  const { chat } = composer.props;
  cx.spawn(async (task) => {
    try {
      await request(composer, op);
      departed(composer, chat, held);
    } catch (error) {
      departed(composer, chat, held, error);
      fail(composer, error, { chat, sent });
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
function fail(composer, error, { chat, sent }) {
  const reason = messageOf(error);
  const back = error?.unsent || error?.unchecked ? null : sent;
  if (composer.props.chat !== chat) {
    keepFor(composer, chat, back, reason);
    return;
  }
  composer.error = reason;
  if (back === null || composer.state.value() !== "" || composer.images.length > 0) return;
  composer.state.set_value(back.content);
  composer.images = back.images;
  remember(composer);
}

/** @param {Composer} composer */
function keepFor(composer, chat, sent, reason) {
  const held = composer.drafts.get(chat);
  const draft = holdsDraft(held) ? held : (sent ?? { content: "", images: [] });
  composer.drafts.set(chat, { content: draft.content, images: draft.images, error: reason });
}
