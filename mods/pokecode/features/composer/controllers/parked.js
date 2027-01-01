/** @import { Composer } from "../composer.js" */
import { contentOf } from "../utils/edits.js";
import { isEmpty, remember } from "./draft.js";

/** @param {Composer} composer */
export function park(composer) {
  const { stash, drafted } = composer.history;
  if (!drafted) return;
  stow(composer, composer.props.chat, { content: stash, images: [] });
}

/** @param {Composer} composer */
export function stow(composer, chat, { content, images }) {
  composer.parked.set(chat, [...(composer.parked.get(chat) ?? []), { content, images }]);
}

/** @param {Composer} composer */
function takeParked(composer, chat) {
  const rest = [...(composer.parked.get(chat) ?? [])];
  const entry = rest.pop();
  if (rest.length > 0) composer.parked.set(chat, rest);
  if (rest.length === 0) composer.parked.delete(chat);
  return entry;
}

/** @param {Composer} composer */
function show(composer, { content, images }) {
  composer.state.set_value(content);
  composer.images = images;
  remember(composer);
}

/** @param {Composer} composer */
export function unpark(composer, chat) {
  if (!composer.parked.has(chat)) return;
  if (composer.props.chat !== chat) {
    const held = composer.drafts.get(chat);
    if (held?.content || held?.images?.length) return;
    composer.drafts.set(chat, takeParked(composer, chat));
    return;
  }
  if (composer.state.value() !== "" || composer.images.length > 0) return;
  show(composer, takeParked(composer, chat));
}

/** @param {Composer} composer */
export function swapParked(composer, cx) {
  const { chat } = composer.props;
  if (!composer.parked.has(chat)) return false;
  const current = isEmpty(composer)
    ? null
    : { content: contentOf(composer.state), images: composer.images };
  const back = takeParked(composer, chat);
  if (current !== null) composer.parked.set(chat, [current, ...(composer.parked.get(chat) ?? [])]);
  show(composer, back);
  const end = composer.state.value().length;
  composer.state.set_selected_range?.({ start: end, end });
  cx.notify();
  return true;
}
