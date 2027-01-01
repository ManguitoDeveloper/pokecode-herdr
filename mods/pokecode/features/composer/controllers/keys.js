/** @import { Composer } from "../composer.js" */
import { chordEvent } from "../components/popups/utils/keys.js";
import { CARET_DELAY_MS, CARET_KEYS, KEY_ACTIONS } from "../composer.constants.js";
import { canStop, escapeAction } from "../composer.model.js";
import { tabComplete } from "./complete.js";
import { isEmpty, recording } from "./draft.js";
import { popupKeyHandled } from "./picks.js";
import { recheck } from "./popup-link.js";
import { stop } from "./send.js";
import { acceptSuggestion, leaveHistory } from "./text.js";

/** @param {Composer} composer */
export function onKey(composer, event, cx) {
  if (recording(composer) && event.key !== "escape") return;
  if (popupKeyHandled(composer, event, cx)) return;
  const action = KEY_ACTIONS[event.key];
  if (action) composer[action](event, cx);
  if (CARET_KEYS.has(event.key)) cx.timer.after(CARET_DELAY_MS, (task) => recheck(composer, task));
}

/** @param {Composer} composer */
export function onFieldKey(composer, chord, cx) {
  cx.propagate();
  onKey(composer, chordEvent(chord), cx);
}

/** @param {Composer} composer */
export function escape(composer, cx) {
  cx.stop_propagation();
  if (composer.voice.cancel(cx)) {
    composer.state.focus();
    return;
  }
  if (composer.history.index !== -1) {
    leaveHistory(composer, cx);
    return;
  }
  const working = composer.props.working === true && canStop(composer.props);
  if (escapeAction({ working, empty: isEmpty(composer) }) === "stop") {
    stop(composer, cx);
    return;
  }
  composer.props.onLeave?.(cx);
}

/** @param {Composer} composer */
export function onTab(composer, cx) {
  if (composer.props.askHub?.pending) {
    cx.stop_propagation();
    composer.props.askHub.take(cx);
    return;
  }
  if (acceptSuggestion(composer, cx)) return;
  if (composer.props.askHub?.aside && isEmpty(composer)) {
    cx.stop_propagation();
    composer.props.askHub.take(cx);
    return;
  }
  tabComplete(composer, cx);
}
