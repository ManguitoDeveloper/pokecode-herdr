/** @import { Composer } from "../composer.js" */
import { pickResult, popupKey } from "../components/popups/popups.js";
import { chordEvent } from "../components/popups/utils/keys.js";
import { SETTING_OF } from "../composer.constants.js";
import { absolutePath } from "../composer.model.js";
import { addFile, attachGuarded } from "./attachments.js";
import { completeRow } from "./complete.js";
import { inTerminal, remember } from "./draft.js";
import { dismiss, syncTrigger } from "./popup-link.js";
import { rowsOf } from "./popup-items.js";
import { send } from "./requests.js";
import { change, engineChat } from "./settings.js";
import { setText } from "./text.js";

/** @param {Composer} composer */
function apply(composer, result, cx) {
  if (result.text !== null) setText(composer, result.text, result.caret, cx);
  if (result.chip !== null)
    attachGuarded(composer, [absolutePath(composer.props.cwd, result.chip.path)], cx, (path) =>
      addFile(composer, path)
    );
  if (result.request !== null) send(composer, result.request, cx);
  if (result.open !== null) composer.openPicker(result.open, cx);
  remember(composer);
  syncTrigger(composer, cx);
  if (result.open === null) composer.state.focus();
  cx.notify();
}

/** @param {Composer} composer */
export function pick(composer, row, cx) {
  const popup = composer.popup;
  if (popup === null || !row) return;
  if (row.disabled) {
    composer.error = row.disabled;
    cx.notify();
    return;
  }
  const text = composer.state.value();
  const result = pickResult(popup.kind, row, {
    text,
    trigger: popup.trigger,
    chat: engineChat(composer),
    cwd: composer.props.cwd,
    terminal: inTerminal(composer),
  });
  composer.popup = null;
  if (SETTING_OF[result.request?.op]) {
    change(composer, result.request, row.label, cx);
    apply(composer, { ...result, request: null }, cx);
    return;
  }
  apply(composer, result, cx);
}

/** @param {Composer} composer */
export function popupKeyHandled(composer, event, cx) {
  const popup = composer.popup;
  if (popup === null || popup.owns) return false;
  const rows = rowsOf(composer, popup);
  const result = popupKey(popup.kind, popup.nav, event, rows.length);
  if (!result.handled) return false;
  cx.stop_propagation();
  popup.nav = result.nav;
  if (result.action === "pick") pick(composer, rows[result.nav.index], cx);
  if (result.action === "complete") completeRow(composer, rows[result.nav.index], cx);
  if (result.action === "close") dismiss(composer, cx);
  cx.notify();
  return true;
}

/** @param {Composer} composer */
export function onPopupAction(composer, chord, cx) {
  if (popupKeyHandled(composer, chordEvent(chord), cx)) return;
  cx.propagate();
}

/** @param {Composer} composer */
export function textPopup(composer) {
  return composer.popup !== null && !composer.popup.owns;
}
