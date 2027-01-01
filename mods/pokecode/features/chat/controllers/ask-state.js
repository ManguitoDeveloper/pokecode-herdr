/** @import { Chat } from "../chat.js" */
import { ASK_GUARD_MS, askRows } from "../components/ask-cards.js";
import { readAll } from "../components/held-card.js";
import { freshAskUi } from "../chat.model.js";
import { noteOf } from "../utils/ask-note.js";
import { guardsAllow, homeIndex, locksAllow } from "../utils/ask-start.js";
import { isTiny } from "../utils/held-doc.js";

/** @param {Chat} chat */
export function askState(chat, view, ask) {
  const ui = chat.askUi.id === ask.id ? chat.askUi : freshAskUi(ask);
  return {
    ask,
    at: 1,
    total: ask.held?.count ?? Math.max(1, view.chat.asks.length + (chat.props.engine ? 1 : 0)),
    index: ui.index,
    look: chat.props.look,
    focus: chat.askFocus,
    sending: chat.sending.has(ask.id),
    stage: ui.stage,
    mode: view.meta?.mode ?? null,
    form: ui.form,
    page: ui.page,
    inputs: chat.inputs,
    since: ui.at,
    deferred: ui.deferred,
    note: noteOf(chat.askNote, ask, view.terminal?.address ?? null, Date.now()),
    textN: ui.n,
    turn: ui.turn,
    scroll: chat.askScroll,
    sheet: ui.sheet,
    seen: ui.seen,
    room: chat.askRoom?.id === ask.id ? chat.askRoom : null,
    area: chat.askArea,
    list: chat.askList,
  };
}

/** @param {Chat} chat */
export function homeCursor(chat, view, ask) {
  if (ask === null || chat.askUi.id !== ask.id) return;
  const state = askState(chat, view, ask);
  if (!guardsAllow(ask) && !locksAllow(ask) && !isTiny(state)) return;
  chat.askUi.index = homeIndex(askRows(state));
}

/** @param {Chat} chat */
export function keepOnPager(chat, view, ask) {
  const row = askRows(askState(chat, view, ask))[chat.askUi.index];
  if (row?.action?.type !== "sheet") homeCursor(chat, view, ask);
}

/** @param {Chat} chat */
export function mayAllow(chat, view, ask) {
  if (ask.cut === true || Date.now() - chat.askUi.at < ASK_GUARD_MS) return false;
  return readAll(askState(chat, view, ask));
}
