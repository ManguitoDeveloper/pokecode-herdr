/** @import { Composer } from "../composer.js" */

/** @param {Composer} composer */
export function hold(composer, chat, kept) {
  if (kept) composer.held.set(chat, { kept, seen: null, sending: false });
}

/** @param {Composer} composer */
export function mirror(composer) {
  const { chat } = composer.props;
  const held = composer.held.get(chat);
  if (!held || held.sending) return;
  const text = composer.state.value();
  const images = composer.images.map((item) => item.path);
  if (text.trim() === "" && images.length === 0) {
    composer.held.delete(chat);
    held.kept(null);
    return;
  }
  const seen = JSON.stringify([text, images]);
  if (seen === held.seen) return;
  held.seen = seen;
  held.kept({ text, images });
}

/** @param {Composer} composer */
export function departing(composer) {
  const held = composer.held.get(composer.props.chat);
  if (held) held.sending = true;
  return held;
}

/** @param {Composer} composer */
export function departed(composer, chat, held, error = null) {
  if (!held) return;
  const gone = error === null || error.unchecked === true;
  if (gone || error.unsent === true) {
    composer.held.delete(chat);
    held.kept(null);
  }
  Object.assign(held, { sending: false, seen: null });
}
