/** @import { Composer } from "../composer.js" */
import { contentOf } from "../utils/edits.js";

/** @param {Composer} composer */
export function inTerminal(composer) {
  return Boolean(composer.props.terminal);
}

/** @param {Composer} composer */
export function isEmpty(composer) {
  return composer.state.value().trim() === "" && composer.images.length === 0;
}

/** @param {Composer} composer */
export function recording(composer) {
  return composer.voice.state.phase === "recording";
}

/** @param {Composer} composer */
export function remember(composer) {
  const value = composer.state.value();
  if (value === composer.track.value) return;
  composer.track = {
    prev: composer.track.value,
    value,
    prevContent: composer.track.content,
    content: contentOf(composer.state),
  };
}

/** @param {Composer} composer */
export function restore(composer, before) {
  composer.state.set_value(before.content ?? before.text);
  remember(composer);
}

/** @param {Composer} composer */
export function insertNewline(composer, cx) {
  composer.state.replace("\n");
  remember(composer);
  cx.notify();
}

/** @param {Composer} composer */
export function refuse(composer, chat, reason) {
  if (composer.props.chat === chat) {
    composer.error = reason;
    return;
  }
  const held = composer.drafts.get(chat);
  const { content = "", images = [] } = held ?? {};
  composer.drafts.set(chat, { content, images, error: reason });
}

/** @param {Composer} composer */
export function switchChat(composer, from, to) {
  composer.voice.cancel(composer.cx);
  if (composer.history.index !== -1) composer.state.set_value(composer.history.stash ?? "");
  const empty = isEmpty(composer);
  if (from !== undefined && !empty)
    composer.drafts.set(from, { content: contentOf(composer.state), images: composer.images });
  if (from !== undefined && empty) composer.drafts.delete(from);
  const draft = composer.drafts.get(to);
  composer.state.set_value(draft?.content ?? "");
  composer.images = draft?.images ?? [];
  composer.history = { index: -1, stash: null };
  composer.error = draft?.error ?? null;
  composer.popup = null;
  composer.dismissed = null;
  remember(composer);
  for (const work of composer.late.get(to) ?? []) work();
  composer.late.delete(to);
}
