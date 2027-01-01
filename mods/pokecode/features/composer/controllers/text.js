/** @import { Composer } from "../composer.js" */
import { historyStep, promptList } from "../composer.model.js";
import { contentOf, messageOf, rangeOf } from "../utils/edits.js";
import { canRecallDown, canRecallUp, promptsOp } from "../utils/history.js";
import { recording, refuse, remember } from "./draft.js";
import { swapParked } from "./parked.js";
import { syncTrigger } from "./popup-link.js";
import { request } from "./requests.js";

/** @param {Composer} composer */
export function setText(composer, text, caret, cx) {
  composer.state.set_value(text);
  composer.state.set_selected_range?.({ start: caret, end: caret });
  remember(composer);
  syncTrigger(composer, cx);
}

/** @param {Composer} composer */
export function insertAtStart(composer, text, cx) {
  if (composer.state.value() === "") setText(composer, text, text.length, cx);
  composer.state.focus();
  cx.notify();
}

/** @param {Composer} composer */
export function suggestion(composer) {
  const text = composer.props.suggestion;
  if (typeof text !== "string" || text === "" || recording(composer)) return null;
  if ((composer.props.terminal?.reason ?? null) !== null) return null;
  if (composer.state.value() !== "" || composer.images.length > 0) return null;
  return text;
}

/** @param {Composer} composer */
export function acceptSuggestion(composer, cx) {
  const text = suggestion(composer);
  if (text === null) return false;
  cx.stop_propagation();
  setText(composer, text, text.length, cx);
  composer.props.onSuggestionUsed?.();
  cx.notify();
  return true;
}

/** @param {Composer} composer */
function setRecalled(composer, text) {
  composer.state.set_value(text);
  const end = composer.state.value().length;
  composer.state.set_selected_range?.({ start: end, end });
  remember(composer);
  if (composer.popup !== null && !composer.popup.owns) composer.popup = null;
  composer.dismissed = null;
}

/** @param {Composer} composer */
export function leaveHistory(composer, cx) {
  const draft = composer.history.stash ?? "";
  composer.history = { index: -1, stash: null };
  composer.recalled = null;
  setRecalled(composer, draft);
  cx.notify();
}

/** @param {Composer} composer */
function stepHistory(composer, dir, cx) {
  const typed = composer.history.index === -1 ? contentOf(composer.state) : composer.state.value();
  const step = historyStep(composer.history, dir, typed, composer.prompts);
  if (step === null) return;
  const entering = composer.history.index === -1;
  const drafted = entering ? composer.state.value().trim() !== "" : composer.history.drafted;
  composer.history = { index: step.index, stash: step.stash, drafted };
  composer.recalled = step.text;
  setRecalled(composer, step.text);
  cx.notify();
}

/** @param {Composer} composer */
export function recall(composer, dir, cx) {
  const text = composer.state.value();
  const range = rangeOf(composer.state);
  const browsing = composer.history.index !== -1;
  if (dir === "up" && !canRecallUp(text, range, browsing)) return;
  if (dir === "down" && !canRecallDown(text, range)) return;
  if (dir === "down" && !browsing) {
    if (swapParked(composer, cx)) cx.stop_propagation();
    return;
  }
  cx.stop_propagation();
  if (browsing && composer.prompts !== null) {
    stepHistory(composer, dir, cx);
    return;
  }
  const chat = composer.props.chat;
  cx.spawn(async (task) => {
    try {
      const folder = composer.props.historyCwd ?? composer.props.cwd;
      const prompts = promptList(await request(composer, promptsOp(folder)));
      const now = composer.state.value();
      if (composer.props.chat !== chat || (now !== text && now !== composer.recalled)) return;
      composer.prompts = prompts;
      stepHistory(composer, dir, task);
    } catch (error) {
      refuse(composer, chat, messageOf(error));
    }
    task.notify();
  });
}
