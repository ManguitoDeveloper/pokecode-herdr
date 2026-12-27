/** @import { Chat } from "../chat.js" */
import { paintOf } from "../../../shared/ui/bands.js";
import { createPool } from "../../../shared/utils/retained-pool.js";
import { ChatRow } from "../components/row.js";
import { windowOf } from "../utils/items.js";
import { AGENT_PAGE } from "../chat.constants.js";
import { awaitsEcho, harnessIn } from "../utils/harness.js";
import { DEFAULT_ID } from "../../../shared/lib/harness/harness.js";
import { windowActive } from "../../../shared/lib/io/front.js";

const MARK_ICONS = new Set(["mascot", "sleep"]);

export function createRows() {
  return createPool(ChatRow);
}

/** @param {Chat} chat */
function present(chat) {
  const { parked = false, rect } = chat.props;
  return !parked && rect !== undefined;
}

/** @param {Chat} chat */
export function rowsShown(chat) {
  return present(chat) && (chat.props.page ?? "chat") === "chat";
}

/** @param {Chat} chat */
function lookKey(chat) {
  const paint = paintOf(chat.props.look);
  if (paint === null) return "";
  const { mode, style, frame, frames, fonts, reduceMotion } = paint;
  return JSON.stringify([mode, style, frame, frames, fonts, reduceMotion]);
}

function guestMarks(view, item, now) {
  const { id } = harnessIn(view);
  if (id === DEFAULT_ID) return [];
  return [id, Boolean(view.terminal?.ref), awaitsEcho(view, item, now)];
}

/** @param {Chat} chat */
function wantedRows(chat, view) {
  const wanted = new Map();
  if (!rowsShown(chat)) return wanted;
  const key = [
    lookKey(chat),
    JSON.stringify(chat.props.owner ?? null),
    chat.mediaRev,
    chat.props.rect.width,
    view.uiKey,
    view.chatId,
    view.chip?.mascot,
  ].join("|");
  const ids = {
    chatId: view.chatId,
    uiKey: view.uiKey,
    mascot: view.chip?.mascot,
    chip: view.chip,
    terminal: view.terminal,
  };
  const now = Date.now();
  for (const item of windowOf(chat, view).items) {
    const sig = [item, key, ...guestMarks(view, item, now)];
    wanted.set(item.id, { sig, props: { chat, item, ids } });
  }
  return wanted;
}

/** @param {Chat} chat */
function wantedMarks(chat, view) {
  const wanted = new Map();
  if (!present(chat) || paintOf(chat.props.look)?.reduceMotion !== false) return wanted;
  for (const chip of view.chips) {
    if (!MARK_ICONS.has(chip.icon.type)) continue;
    const props = {
      mascot: chip.mascot,
      status: chip.mark,
      scale: 1,
      reduceMotion: false,
      clockKey: `chip-${chip.key}`,
    };
    wanted.set(chip.key, { sig: [chip.mark, chip.mascot], props });
  }
  return wanted;
}

/** @param {Chat} chat */
function movingEntity(chat, id) {
  if (id === AGENT_PAGE) return chat.agentView;
  return chat.rows.entity(id);
}

/** @param {Chat} chat */
export function followMoving(chat, cx) {
  const inFront = windowActive();
  for (const [id, drawnInFront] of chat.moving) {
    if (drawnInFront === inFront) continue;
    chat.moving.set(id, inFront);
    const entity = movingEntity(chat, id);
    if (entity) cx.notify(entity);
  }
}

/** @param {Chat} chat */
function forgetGone(chat, wanted) {
  for (const id of chat.moving.keys())
    if (id !== AGENT_PAGE && !wanted.has(id)) chat.moving.delete(id);
  if (chat.agentView === null) chat.moving.delete(AGENT_PAGE);
}

/** @param {Chat} chat */
export function retain(chat, cx) {
  const view = chat.derive();
  const wanted = wantedRows(chat, view);
  const rows = chat.rows.sync(cx, wanted);
  forgetGone(chat, wanted);
  followMoving(chat, cx);
  const marks = chat.marks.sync(cx, wantedMarks(chat, view));
  return rows || marks;
}
