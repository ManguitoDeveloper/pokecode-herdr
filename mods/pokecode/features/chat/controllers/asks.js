/** @import { Chat } from "../chat.js" */
import { InputState } from "gpui-base";
import { STATES } from "../../terminal/utils/screen-state.js";
import {
  dialogAsk,
  latestCallAsk,
  mismatchReport,
  readingAsk,
  screenAsk,
  terminalAsk,
} from "../../terminal/utils/chat.js";
import { DEFAULT_ID } from "../../../shared/lib/harness/harness.js";
import { ASK_PLACEHOLDERS, askKey, askRows } from "../components/ask-cards.js";
import { textFocused } from "../../../shared/ui/text-focus.js";
import { heldSignature } from "../utils/held-doc.js";
import {
  ASK_GRACE_MS,
  ASK_INPUTS,
  MAX_QUESTIONS,
  NO_TERMINAL,
  SENT_HOLD_MS,
} from "../chat.constants.js";
import { askStep, freshAskUi } from "../chat.model.js";
import { QUESTION_LEAD } from "../components/question-block.js";
import { canAnswer, harnessIn, readonlyAsk } from "../utils/harness.js";
import { keptNote } from "../utils/ask-note.js";
import { unaim } from "./ask-aim.js";
import { trackCardFields } from "./ask-fields.js";
import { askState, homeCursor, keepOnPager, mayAllow } from "./ask-state.js";
import { fire } from "./request.js";
import { answerHeld, enterHeld, heldCardOf, leaveHeld, seenOf } from "./held.js";
import { claimCard, offerCard, passing } from "./ask-claim.js";
import { followPanel, followScroll } from "./ask-room.js";

/** @param {Chat} chat */
export function makeAskInputs(chat, cx) {
  chat.askFocus = cx.focus_handle();
  const named = Object.fromEntries(
    ASK_INPUTS.map((name) => [name, InputState.new({ placeholder: ASK_PLACEHOLDERS[name] })])
  );
  const other = Array.from({ length: MAX_QUESTIONS }, () =>
    InputState.new({ placeholder: ASK_PLACEHOLDERS.other })
  );
  const notes = Array.from({ length: MAX_QUESTIONS }, () =>
    InputState.new({ placeholder: ASK_PLACEHOLDERS.notes })
  );
  chat.inputs = { ...named, other, notes };
  trackCardFields(chat);
  for (const name of ASK_INPUTS) named[name].on("submit", (_event, cx) => submitAsk(chat, cx));
}

/** @param {Chat} chat */
export function askOf(chat, view) {
  return (
    heldCardOf(chat, view) ??
    view.chat.asks[0] ??
    blockedAsk(chat, view) ??
    chat.props.engine ??
    null
  );
}

function guestAsk(view, harness) {
  const question = readonlyAsk(harness, view.chat.items);
  if (question !== null || view.meta?.state !== "blocked") return question;
  return latestCallAsk(harness.name, view.chat.items);
}

/** @param {Chat} chat */
function promptedAsk(chat, view, harness, key) {
  const { prompt } = view.terminal;
  if (!prompt) {
    chat.askHeld = null;
    return guestAsk(view, harness);
  }
  const reason = chat.props.composerReason ?? null;
  const tail = chat.props.link?.tails?.info(view.tailKey);
  const live = tail?.live === true && tail.read === true;
  const shown = { items: view.chat.items, prompt, reason, live, held: chat.askHeld };
  const { held, ask } = screenAsk(harness, key, shown);
  chat.askHeld = held;
  return ask;
}

/** @param {Chat} chat */
export function refreshHeld(chat) {
  if (chat.askHeld?.waiting !== true) return false;
  chat.askHeld.waiting = false;
  syncAsk(chat, chat.derive());
  return chat.askHeld?.waiting === true;
}

function screenCard(harness, key, screen) {
  if (screen?.state !== STATES.dialog) return null;
  return dialogAsk(key, screen.dialog, harness.id);
}

/** @param {Chat} chat */
function blockedAsk(chat, view) {
  const { terminal } = view;
  if (terminal === null) return null;
  const harness = harnessIn(view);
  const key = terminal.ref?.key ?? terminal.address;
  if (!canAnswer(harness))
    return guestAsk(view, harness) ?? screenCard(harness, key, terminal.screen);
  if (harness.id !== DEFAULT_ID)
    return promptedAsk(chat, view, harness, key) ?? screenCard(harness, key, terminal.screen);
  const asking = view.meta?.state === "blocked" || terminal.screen?.state === STATES.ask;
  if (asking)
    return settleMismatch(
      chat,
      view,
      terminalAsk(
        key,
        view.chat.activity,
        view.chat.items,
        terminal.prompt,
        chat.props.composerReason ?? null
      )
    );
  chat.askSeen = null;
  return screenCard(harness, key, terminal.screen);
}

/** @param {Chat} chat */
function settleMismatch(chat, view, card) {
  if (card.mismatch !== true) {
    chat.askSeen = null;
    return card;
  }
  if (chat.askSeen?.id !== card.id) chat.askSeen = { id: card.id, at: Date.now(), logged: false };
  const seen = chat.askSeen;
  seen.reading = Date.now() - seen.at < ASK_GRACE_MS;
  if (seen.reading) return readingAsk(card);
  if (!seen.logged) {
    seen.logged = true;
    chat.props.handlers?.logMismatch?.(mismatchReport(card.prompt, view.chat.items));
  }
  return card;
}

/** @param {Chat} chat */
export function showRequest(chat, handlers, cx) {
  handlers.page?.("chat", cx);
  chat.ui.stuck = true;
  const view = chat.derive();
  claimCard(chat, view, askOf(chat, view));
  cx.notify();
}

const rewritten = (chat, ask) =>
  Boolean(ask?.held && chat.askUi.held) && chat.askUi.held.doc !== heldSignature(ask);

/** @param {Chat} chat */
export function syncAsk(chat, view) {
  const typing = textFocused();
  const ask = askOf(chat, view);
  const hub = chat.props.askHub;
  const answerable = offerCard(chat, view, ask);
  const { shown, unseen, seen } = seenOf(chat, ask);
  if ((seen?.id ?? null) === chat.askUi.id && !rewritten(chat, seen)) {
    followPanel(chat, view, seen);
    return;
  }
  leaveHeld(chat);
  delete chat.askList?.top;
  chat.askNote = keptNote(chat.askNote, ask);
  const claims = answerable && shown;
  const deferred = claims && (passing(ask) || hub?.busy() === true || typing);
  chat.askUi = { ...freshAskUi(seen), deferred };
  if (!unseen) {
    enterHeld(chat, view, ask);
    homeCursor(chat, view, ask);
  }
  followPanel(chat, view, seen);
  if (claims && !deferred) chat.askFocus?.focus();
}

/** @param {Chat} chat */
function sendAnswer(chat, view, ask, payload, cx) {
  if (chat.sending.has(ask.id)) return;
  if (ask.held) {
    answerHeld(chat, ask, payload, cx);
    return;
  }
  chat.sending.add(ask.id);
  fire(chat.props.link, "answer", { chat: view.chatId, ...payload }).then((sent) => {
    if (sent !== false) return;
    chat.sending.delete(ask.id);
    cx.notify();
  });
}

/** @param {Chat} chat */
export function act(chat, view, ask, action, cx) {
  if (!isCurrent(chat, ask)) return;
  const step = askStep(chat.askUi, ask, action);
  if (ask.held && step.send?.decision === "once" && !mayAllow(chat, view, ask)) return;
  const staged = step.ui.stage !== chat.askUi.stage;
  const paged = step.ui.page !== chat.askUi.page;
  chat.askUi = step.ui;
  if (staged) unaim(chat);
  if (staged && step.ui.stage === "choose") homeCursor(chat, view, ask);
  if (action.type === "sheet") keepOnPager(chat, view, ask);
  if (step.send !== null) sendAnswer(chat, view, ask, step.send, cx);
  if (step.engine !== null) chat.props.handlers?.engine?.(step.engine, ask, cx);
  if (step.terminal !== null) answerTerminal(chat, view, ask, step.terminal, cx);
  moveKeys(chat, { staged, paged }, cx);
  cx.notify();
}

/** @param {Chat} chat */
function moveKeys(chat, { staged, paged }, cx) {
  const { stage } = chat.askUi;
  if (staged) cx.timer.after(0, () => chat.inputs?.[stage]?.focus());
  if (!paged) return;
  cx.timer.after(0, () => chat.askFocus?.focus());
  chat.askScroll?.scroll_to_item(0);
}

/** @param {Chat} chat */
function isCurrent(chat, ask) {
  if (chat.askUi.id === ask.id) return true;
  return !ask.held && askOf(chat, chat.derive())?.id === ask.id;
}

/** @param {Chat} chat */
function failNote(chat, view, ask, text) {
  chat.askNote = { id: ask.id, address: view.terminal?.address ?? null, at: Date.now(), text };
}

/** @param {Chat} chat */
function answerTerminal(chat, view, ask, choice, cx) {
  const answer = chat.props.handlers?.terminalAnswer;
  if (chat.sending.has(ask.id)) return;
  if (answer === undefined || view.terminal === null) {
    failNote(chat, view, ask, NO_TERMINAL);
    return;
  }
  chat.sending.add(ask.id);
  chat.askNote = null;
  cx.spawn(async (task) => {
    const outcome = await answer({ address: view.terminal.address, shown: ask.prompt, choice });
    if (!outcome.ok) failNote(chat, view, ask, outcome.message);
    if (outcome.ok) await task.sleep(SENT_HOLD_MS);
    chat.sending.delete(ask.id);
    task.notify();
  });
}

/** @param {Chat} chat */
function submitAsk(chat, cx) {
  const view = chat.derive();
  const ask = askOf(chat, view);
  if (ask === null || chat.askUi.id !== ask.id) return;
  const next = askKey(askState(chat, view, ask), { keystroke: "enter" });
  if (next.action !== null) act(chat, view, ask, next.action, cx);
}

/** @param {Chat} chat */
export function moveAsk(chat, view, ask, index, cx) {
  if (chat.askUi.id !== ask.id) return;
  chat.askUi = { ...chat.askUi, index };
  const rows = askRows(askState(chat, view, ask));
  const at = rows.filter((row) => row.zone === "body").indexOf(rows[index]);
  if (at >= 0) chat.askScroll?.scroll_to_item(QUESTION_LEAD + at);
  followScroll(chat, cx);
  cx.notify();
}

/** @param {Chat} chat */
export function sweepSending(chat, view) {
  const current = askOf(chat, view);
  const live = new Set(
    [...view.chat.asks, ...(current === null ? [] : [current])].map((ask) => ask.id)
  );
  for (const id of chat.sending) {
    if (!live.has(id)) chat.sending.delete(id);
  }
}
