/** @import { Chat } from "../chat.js" */
import { ASK_GUARD_MS } from "../components/ask-cards.js";
import { pageKey, readAll } from "../components/held-card.js";
import { FRAME_MS } from "../chat.constants.js";
import { HELD_MIN_LINES, HELD_SHEET_LINES } from "../utils/held-copy.js";
import { crampedAt, heldSheet, isMeasured } from "../utils/held-doc.js";
import { unaim } from "./ask-aim.js";
import { restartWait } from "./ask-claim.js";
import { askState, homeCursor } from "./ask-state.js";

const ROW_PX = 20;
const GROWN_PX = 0.5;

function fewerRows(ask, room) {
  const drawn = Math.min(room.rows, heldSheet(ask, 0, room.rows).total);
  return Math.max(HELD_MIN_LINES, drawn - Math.ceil((room.content - room.view) / ROW_PX));
}

/** @param {Chat} chat */
function keepRead(chat, view, ask, room) {
  if (room.read?.turn !== chat.askUi.turn || Date.now() - room.read.at < ASK_GUARD_MS) return;
  if (readAll(askState(chat, view, ask))) chat.askUi.seen = heldSheet(ask).total;
}

/** @param {Chat} chat */
function fullAgain(chat, view, ask, room) {
  keepRead(chat, view, ask, room);
  Object.assign(room, {
    tiny: false,
    read: null,
    rows: HELD_SHEET_LINES,
    gen: room.gen + 1,
    key: undefined,
    view: undefined,
    content: undefined,
    cap: undefined,
    panel: undefined,
  });
  homeCursor(chat, view, ask);
  restartWait(chat);
}

/** @param {Chat} chat */
function settle(chat, view, ask, room) {
  room.due = null;
  const key = pageKey(askState(chat, view, ask));
  if (!isMeasured(room, key) || room.content <= room.view + GROWN_PX) return;
  const rows = fewerRows(ask, room);
  room.cap = room.view;
  room.panel = chat.props.rect?.height;
  room.tiny = rows >= room.rows;
  room.rows = Math.min(rows, room.rows);
  homeCursor(chat, view, ask);
}

/** @param {Chat} chat */
function note(chat, view, ask, room, { part, height }) {
  const read = () => readAll(askState(chat, view, ask));
  keepRead(chat, view, ask, room);
  if (part === "view" && height > room.cap + GROWN_PX) return fullAgain(chat, view, ask, room);
  const before = read();
  const moved = room.last[part] !== height;
  room[part] = height;
  room.last[part] = height;
  const now = read();
  if (!now) room.read = null;
  if (now && !before) {
    room.read = { turn: chat.askUi.turn, at: Date.now() };
    chat.askUi.at = room.read.at;
    unaim(chat);
    return;
  }
  if (moved) restartWait(chat);
}

/** @param {Chat} chat */
export function measureAsk(chat, view, ask, size, cx) {
  if (chat.askUi.id !== ask.id) return;
  if (chat.askRoom?.id !== ask.id)
    chat.askRoom = { id: ask.id, rows: HELD_SHEET_LINES, gen: 0, last: {} };
  const room = chat.askRoom;
  if (size.key !== pageKey(askState(chat, view, ask))) return;
  if (room.key !== size.key)
    Object.assign(room, { key: size.key, view: undefined, content: undefined });
  if (room[size.part] === size.height) return;
  note(chat, view, ask, room, size);
  cx.notify();
  const { turn } = chat.askUi;
  if (room.due === turn) return;
  room.due = turn;
  cx.timer.after(0, (task) => {
    if (chat.askUi.turn !== turn) return;
    settle(chat, view, ask, room);
    task.notify();
  });
}

/** @param {Chat} chat */
export function followColumn(chat, height, cx) {
  const before = chat.askColumn;
  chat.askColumn = height;
  if (before === undefined || before === height) return;
  if (chat.askRoom?.id !== chat.askUi.id) return;
  restartWait(chat);
  cx.notify();
}

const roomOf = (chat, ask) => (chat.askRoom?.id === ask.id ? chat.askRoom : null);

const shrunk = (room) => room !== null && (room.tiny || room.rows < HELD_SHEET_LINES);

/** @param {Chat} chat */
function refit(chat, view, ask) {
  const room = roomOf(chat, ask);
  if (room !== null) return fullAgain(chat, view, ask, room);
  homeCursor(chat, view, ask);
  restartWait(chat);
}

/** @param {Chat} chat */
export function followArea(chat, view, ask, height, cx) {
  const before = chat.askArea;
  const mine = Boolean(ask?.held) && chat.askUi.id === ask.id;
  const known = mine ? roomOf(chat, ask) : null;
  if (known !== null) keepRead(chat, view, ask, known);
  chat.askArea = height;
  if (before === height || !mine) return;
  const crossed = crampedAt(ask, before) !== crampedAt(ask, height);
  const roomier = height > before + GROWN_PX && shrunk(roomOf(chat, ask));
  if (crossed || roomier) refit(chat, view, ask);
  cx.notify();
}

/** @param {Chat} chat */
export function followLines(chat, view, ask, lines) {
  const before = chat.askLines;
  chat.askLines = lines;
  if (before === undefined || before === lines || chat.askUi.id !== ask.id) return;
  if (shrunk(roomOf(chat, ask))) refit(chat, view, ask);
}

/** @param {Chat} chat */
export function followList(chat, { key, part, height }, cx) {
  if (chat.askList?.key !== key) chat.askList = { key, heights: {} };
  if (chat.askList.heights[part] === height) return;
  chat.askList.heights[part] = height;
  followScroll(chat, cx);
  cx.notify();
}

/** @param {Chat} chat */
export function followScroll(chat, cx) {
  const list = chat.askList;
  if (!list?.heights.view) return;
  cx.timer.after(FRAME_MS, (later) => {
    if (chat.askList !== list) return;
    const drawn = chat.askScroll?.viewport_size().height;
    if (!drawn) return;
    const scale = list.heights.view / drawn;
    const top = chat.askScroll.offset().y * scale;
    if (list.top === top && list.scale === scale) return;
    Object.assign(list, { top, scale });
    later.notify();
  });
}

/** @param {Chat} chat */
export function followPanel(chat, view, ask) {
  const { left, width, height } = chat.props.rect ?? {};
  if (height === undefined) return;
  const place = `${left} ${width} ${height}`;
  const moved = chat.askPanel !== undefined && chat.askPanel !== place;
  chat.askPanel = place;
  if (!ask?.held || chat.askUi.id !== ask.id) return;
  const room = chat.askRoom;
  if (room?.id === ask.id && height > room.panel + GROWN_PX) {
    fullAgain(chat, view, ask, room);
    return;
  }
  if (moved) restartWait(chat);
}
