/** @import { Composer } from "../composer.js" */
import { popupNav, popupTrigger } from "../components/popups/popups.js";
import { EFFORT_OFF, offers, onToken } from "../composer.model.js";
import { FOCUS_DELAY_MS, REOPEN_GUARD_MS } from "../composer.constants.js";
import { rangeOf, tokensOf } from "../utils/edits.js";
import { busy } from "./settings.js";
import { loadItems } from "./popup-items.js";

function freshPopup(kind, owns, trigger, nav) {
  return { kind, owns, trigger, nav, items: [], loading: false, failed: false, now: Date.now() };
}

function triggerAt(range, text) {
  const selecting = range !== null && range.start !== range.end;
  if (selecting) return null;
  return popupTrigger(text, range?.end);
}

/** @param {Composer} composer */
function ignored(composer, trigger) {
  if (!offers(composer.props, trigger.kind)) return true;
  return onToken(tokensOf(composer.state), trigger.from, trigger.to);
}

/** @param {Composer} composer */
export function activeTrigger(composer) {
  const trigger = triggerAt(rangeOf(composer.state), composer.state.value());
  if (trigger === null || ignored(composer, trigger)) return null;
  return trigger;
}

/** @param {Composer} composer */
function clearTrigger(composer) {
  composer.dismissed = null;
  if (composer.popup !== null && !composer.popup.owns) composer.popup = null;
}

/** @param {Composer} composer */
function followTrigger(composer, trigger) {
  composer.popup.trigger = trigger;
  if (composer.popup.nav.query !== trigger.query) composer.popup.nav = popupNav(trigger.query);
}

/** @param {Composer} composer */
function openText(composer, trigger, cx) {
  composer.popup = freshPopup(trigger.kind, false, trigger, popupNav(trigger.query));
  loadItems(composer, composer.popup, cx);
}

/** @param {Composer} composer */
export function syncTrigger(composer, cx) {
  const range = rangeOf(composer.state);
  const text = composer.state.value();
  const trigger = triggerAt(range, text);
  composer.synced = { text, start: range?.start, end: range?.end };
  if (trigger === null || ignored(composer, trigger)) {
    clearTrigger(composer);
    return;
  }
  if (composer.popup?.owns) return;
  if (composer.dismissed?.kind === trigger.kind && composer.dismissed.from === trigger.from) return;
  if (composer.popup?.kind === trigger.kind) {
    followTrigger(composer, trigger);
    return;
  }
  openText(composer, trigger, cx);
}

/** @param {Composer} composer */
export function recheck(composer, cx) {
  if (composer.popup === null || composer.popup.owns) return;
  const range = rangeOf(composer.state);
  const same =
    composer.synced?.text === composer.state.value() &&
    composer.synced?.start === range?.start &&
    composer.synced?.end === range?.end;
  if (same) return;
  syncTrigger(composer, cx);
  cx.notify();
}

/** @param {Composer} composer */
function refuse(composer, text, cx) {
  composer.error = text;
  cx.notify();
}

/** @param {Composer} composer */
function justClosed(composer, kind) {
  const closed = composer.closedPicker;
  return closed?.kind === kind && Date.now() - closed.at < REOPEN_GUARD_MS;
}

/** @param {Composer} composer */
export function openPicker(composer, kind, cx) {
  if (kind === "history") {
    composer.props.onHistory?.(cx);
    return;
  }
  if (!offers(composer.props, kind)) return;
  const refusal = composer.props.terminal?.reason;
  if (refusal) {
    refuse(composer, refusal, cx);
    return;
  }
  if (busy(composer, kind)) return;
  if (kind === "effort" && composer.props.terminal?.effort === false) {
    refuse(composer, EFFORT_OFF, cx);
    return;
  }
  if (justClosed(composer, kind)) {
    composer.closedPicker = null;
    return;
  }
  const toggled = composer.popup?.kind === kind && composer.popup.owns;
  composer.popup = null;
  if (toggled) {
    composer.state.focus();
    cx.notify();
    return;
  }
  composer.error = null;
  composer.stops.delete(composer.props.chat);
  composer.popup = freshPopup(kind, true, null, popupNav());
  loadItems(composer, composer.popup, cx);
  cx.timer.after(FOCUS_DELAY_MS, () => composer.pickerFocus.focus());
  cx.notify();
}

/** @param {Composer} composer */
export function dismiss(composer, cx) {
  const popup = composer.popup;
  composer.popup = null;
  if (popup?.owns) composer.closedPicker = { kind: popup.kind, at: Date.now() };
  if (popup !== null && !popup.owns)
    composer.dismissed = { kind: popup.kind, from: popup.trigger.from };
  if (popup?.owns) composer.state.focus();
  cx.notify();
}
