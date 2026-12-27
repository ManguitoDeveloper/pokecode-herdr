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
import { ASK_PLACEHOLDERS, askKey } from "../components/ask-cards.js";
import {
  ASK_GRACE_MS,
  ASK_INPUTS,
  MAX_QUESTIONS,
  NO_TERMINAL,
  SENT_HOLD_MS,
} from "../chat.constants.js";
import { askStep, freshAskUi } from "../chat.model.js";
import { canAnswer, harnessIn, readonlyAsk } from "../utils/harness.js";
import { keptNote, noteOf } from "../utils/ask-note.js";
import { fire } from "./request.js";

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
  for (const name of ASK_INPUTS) named[name].on("submit", (_event, cx) => submitAsk(chat, cx));
}

/** @param {Chat} chat */
export function askOf(chat, view) {
  return chat.props.engine ?? view.chat.asks[0] ?? blockedAsk(chat, view);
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

/** @param {Chat} chat */
function blockedAsk(chat, view) {
  const { terminal } = view;
  if (terminal === null) return null;
  const harness = harnessIn(view);
  if (!canAnswer(harness)) return guestAsk(view, harness);
  const key = terminal.ref?.key ?? terminal.address;
  if (harness.id !== DEFAULT_ID) return promptedAsk(chat, view, harness, key);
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
  if (terminal.screen?.state !== STATES.dialog) return null;
  return dialogAsk(key, terminal.screen.dialog);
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
  chat.askFocus?.focus();
  cx.notify();
}

/** @param {Chat} chat */
export function syncAsk(chat, view) {
  const ask = askOf(chat, view);
  const hub = chat.props.askHub;
  const answerable =
    ask !== null && ask.kind !== "readonly" && (ask.kind !== "terminal" || ask.choices === true);
  if (hub) {
    hub.pending = answerable;
    hub.take = (cx) => takeAsk(chat, cx);
  }
  if ((ask?.id ?? null) === chat.askUi.id) return;
  chat.askNote = keptNote(chat.askNote, ask);
  const claims = answerable && chat.props.open && chat.props.page === "chat";
  const deferred = claims && hub?.busy() === true;
  chat.askUi = { ...freshAskUi(ask), deferred };
  if (claims && !deferred) chat.askFocus?.focus();
}

/** @param {Chat} chat */
function takeAsk(chat, cx) {
  chat.askUi = { ...chat.askUi, deferred: false, at: Date.now() };
  chat.askFocus?.focus();
  cx?.notify();
}

/** @param {Chat} chat */
export function askState(chat, view, ask) {
  return {
    ask,
    at: 1,
    total: Math.max(1, view.chat.asks.length + (chat.props.engine ? 1 : 0)),
    index: chat.askUi.index,
    look: chat.props.look,
    focus: chat.askFocus,
    sending: chat.sending.has(ask.id),
    stage: chat.askUi.stage,
    mode: view.meta?.mode ?? null,
    form: chat.askUi.form,
    page: chat.askUi.page,
    inputs: chat.inputs,
    since: chat.askUi.at,
    deferred: chat.askUi.deferred,
    note: noteOf(chat.askNote, ask, view.terminal?.address ?? null, Date.now()),
    textN: chat.askUi.n,
  };
}

/** @param {Chat} chat */
export function act(chat, view, ask, action, cx) {
  const step = askStep(chat.askUi, ask, action);
  const staged = step.ui.stage !== chat.askUi.stage;
  const paged = step.ui.page !== chat.askUi.page;
  chat.askUi = step.ui;
  if (step.send !== null) {
    chat.sending.add(ask.id);
    fire(chat.props.link, "answer", { chat: view.chatId, ...step.send });
  }
  if (step.engine !== null) chat.props.handlers?.engine?.(step.engine, ask, cx);
  if (step.terminal !== null) answerTerminal(chat, view, ask, step.terminal, cx);
  if (staged) cx.timer.after(0, () => chat.inputs?.[step.ui.stage]?.focus());
  if (paged) cx.timer.after(0, () => chat.askFocus?.focus());
  cx.notify();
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
  if (ask === null) return;
  const next = askKey(askState(chat, view, ask), { keystroke: "enter" });
  if (next.action !== null) act(chat, view, ask, next.action, cx);
}

/** @param {Chat} chat */
export function moveAsk(chat, index, cx) {
  chat.askUi = { ...chat.askUi, index };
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
