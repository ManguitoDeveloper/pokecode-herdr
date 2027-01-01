/** @import { Chat } from "../chat.js" */
import { textFocused } from "../../../shared/ui/text-focus.js";
import { ASK_GUARD_MS } from "../components/ask-cards.js";
import { guardsAllow } from "../utils/ask-start.js";
import { unaim } from "./ask-aim.js";
import { homeCursor } from "./ask-state.js";
import { offerHeld } from "./held.js";

const RESTART_BURST_MS = 5000;

export const passing = (ask) =>
  ask?.kind === "engine" && ask.actions?.every((action) => action.key === "dismiss") === true;

/** @param {Chat} chat */
export function restartWait(chat) {
  unaim(chat);
  const now = Date.now();
  const ui = chat.askUi;
  const fresh = !ui.burst || now - (ui.moved || ui.at) >= ASK_GUARD_MS;
  ui.moved = now;
  if (!fresh && now - ui.burst > RESTART_BURST_MS) return;
  if (fresh) ui.burst = now;
  ui.at = now;
}

/** @param {Chat} chat */
export function claimCard(chat, view, ask) {
  if (ask !== null) homeCursor(chat, view, ask);
  unaim(chat);
  chat.askUi = { ...chat.askUi, deferred: false, at: Date.now(), burst: 0 };
  chat.askFocus?.focus();
}

const holdsKeys = (chat) => chat.askFocus?.is_focused?.() === true;

/** @param {Chat} chat */
export function touchCard(chat, view, ask, cx) {
  if (!guardsAllow(ask) || chat.askUi.id !== ask.id) return;
  if (chat.askUi.stage !== "choose" || holdsKeys(chat)) return;
  homeCursor(chat, view, ask);
  chat.askUi.at = Date.now();
  cx.notify();
}

/** @param {Chat} chat */
export function steadyCard(chat, view, ask) {
  if (!guardsAllow(ask) || chat.askUi.id !== ask.id) return;
  const keyed = holdsKeys(chat);
  if (keyed && chat.askUi.away !== true) return;
  homeCursor(chat, view, ask);
  chat.askUi.away = !keyed;
  if (keyed) chat.askUi.at = Date.now();
}

/** @param {Chat} chat */
function takeAsk(chat, view, ask, cx) {
  if (textFocused() || (chat.askUi.id !== null && chat.askUi.id !== ask.id)) return;
  claimCard(chat, view, ask);
  cx?.notify();
}

/** @param {Chat} chat */
export function offerCard(chat, view, ask) {
  const answerable = offerHeld(chat, view, ask, (cx) => takeAsk(chat, view, ask, cx));
  const hub = chat.props.askHub;
  if (hub && passing(ask)) {
    hub.pending = false;
    hub.aside = true;
  }
  return answerable;
}
