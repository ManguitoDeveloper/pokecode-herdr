import { galleryChord, openGallery, stepGallery } from "../images.model.js";

const FOCUS_DELAY_MS = 50;
const SHOW_DELAY_MS = 16;

export function createChatGallery({ cx, media, onWorkbench }) {
  const focus = cx.focus_handle();
  let state = null;
  let returnTo = null;
  let runs = 0;

  function current() {
    if (state === null) return null;
    return state.items[state.index];
  }

  function prepare() {
    const tile = current();
    if (tile !== null) media.prepareViewer(tile.key);
  }

  function open(tiles, id, eventCx, chat) {
    const next = openGallery(tiles, id);
    if (next === null) return false;
    runs += 1;
    const run = runs;
    const back = eventCx.focus_handle();
    returnTo = { id, handle: back };
    state = { ...next, chat, shown: false };
    prepare();
    cx.timer.after(SHOW_DELAY_MS, (later) => {
      if (run !== runs || state === null) return;
      state = { ...state, shown: true };
      (later ?? cx).notify();
    });
    cx.timer.after(FOCUS_DELAY_MS, () => {
      if (run === runs && state !== null) focus.focus();
    });
    cx.notify();
    return true;
  }

  function close() {
    if (state === null) return;
    const back = returnTo;
    state = null;
    runs += 1;
    cx.notify();
    if (back !== null) cx.timer.after(FOCUS_DELAY_MS, () => back.handle.focus());
  }

  function step(delta, eventCx) {
    if (state === null) return;
    const next = stepGallery(state, delta);
    if (next === state) return;
    state = next;
    prepare();
    (eventCx ?? cx).notify();
  }

  function reveal() {
    const tile = current();
    if (tile !== null) media.reveal(tile.path);
  }

  function workbench() {
    const tile = current();
    if (tile === null) return;
    const { path } = tile;
    close();
    onWorkbench(path);
  }

  function key(event, eventCx) {
    const action = galleryChord(event);
    if (action === null) return;
    eventCx.stop_propagation();
    if (action === "close") close();
    if (action === "prev") step(-1, eventCx);
    if (action === "next") step(1, eventCx);
  }

  function holds(chat) {
    return state !== null && state.chat === chat;
  }

  return {
    open,
    close,
    step,
    key,
    reveal,
    workbench,
    holds,
    focus,
    state: () => state,
    returnTarget: () => returnTo,
    isOpen: () => state !== null,
  };
}
