/** @import { Chat } from "../chat.js" */
import { anchorAt, reachesTop, rearmed, rowTops, scrollTopOf } from "../utils/scroll.js";
import { ITEM_GAP } from "../components/cards.js";
import { FRAME_MS, HEAD_ROWS, ITEM_STEP, READING_PAD, TURNS } from "../chat.constants.js";
import { capStart, itemWeight, lastIdOf, windowOf } from "../utils/items.js";
import { fire } from "./request.js";

/** @param {Chat} chat */
export function restick(chat, cx) {
  chat.ui.stuck = true;
  chat.ui.away = 0;
  chat.ui.selection = null;
  chat.ui.selecting = chat.ui.held;
  chat.ui.seenId = lastIdOf(chat.derive().items);
  cx.notify();
}

/** @param {Chat} chat */
export function onWheel(chat, event, cx) {
  chat.ui.content = event.bounds ?? null;
  const before = chat.ui.stuck;
  chat.ui.away = Math.max(0, chat.ui.away + (event.delta?.y ?? 0));
  chat.ui.stuck = chat.ui.away === 0;
  if (before && !chat.ui.stuck) chat.ui.seenId = lastIdOf(chat.derive().items);
  if (before !== chat.ui.stuck) cx.notify();
}

/** @param {Chat} chat */
export function onViewportWheel(chat, event, cx) {
  const { content } = chat.ui;
  const viewport = event.bounds;
  if (!content || !viewport) return;
  const delta = event.delta?.y ?? 0;
  const scrollTop = scrollTopOf(viewport, content);
  chat.ui.scrollTop = Math.max(0, scrollTop - delta);
  const settled = {
    scrollTop: chat.ui.scrollTop,
    view: viewport.height,
    height: content.height,
    loadedHeight: chat.ui.loadedHeight,
    loadedAt: chat.ui.loadedAt,
    now: Date.now(),
  };
  if (rearmed(settled)) chat.ui.armed = true;
  if (reachesTop({ scrollTop, delta, view: viewport.height })) autoLoad(chat, cx);
}

/** @param {Chat} chat */
function autoLoad(chat, cx) {
  const { open, parked = false, page = "chat" } = chat.props;
  if (!chat.ui.armed || !open || parked || page !== "chat") return;
  const view = chat.derive();
  const { hidden } = windowOf(chat, view);
  const first = view.chat.items[0];
  const exhausted =
    view.chat.more !== true || first === undefined || chat.ui.askedBefore === first.id;
  if (hidden === 0 && exhausted) return;
  chat.ui.armed = false;
  chat.ui.loadedHeight = chat.ui.content.height;
  chat.ui.loadedAt = Date.now();
  loadEarlier(chat, view, hidden, cx, chat.ui.scrollTop);
}

/** @param {Chat} chat */
function anchorFor(chat, view, scrollTop) {
  const ids = windowOf(chat, view).items.map((item) => item.id);
  const rows = rowTops(ids, chat.ui.heights, {
    pad: READING_PAD.y,
    head: chat.ui.head + ITEM_GAP,
    gap: ITEM_GAP,
  });
  const anchor = anchorAt(rows, scrollTop, chat.ui.viewHeight);
  if (anchor === null) return null;
  return { ...anchor, phase: 1 };
}

/** @param {Chat} chat */
function widen(chat, view, hidden) {
  chat.ui.turns += TURNS;
  chat.ui.cap += ITEM_STEP;
  chat.ui.floorId = view.items[capStart(view.items.slice(0, hidden), ITEM_STEP)].id;
}

/** @param {Chat} chat */
function askMore(chat, view) {
  const first = view.chat.items[0];
  chat.ui.askedBefore = first.id;
  fire(chat.props.link, "more", { chat: view.uiKey, before: first.id, turns: TURNS });
}

/** @param {Chat} chat */
function prefetch(chat, view) {
  const first = view.chat.items[0];
  if (view.chat.more !== true || first === undefined || chat.ui.askedBefore === first.id) return;
  const { hidden } = windowOf(chat, view);
  const weight = view.items.slice(0, hidden).reduce((sum, item) => sum + itemWeight(item), 0);
  if (weight < ITEM_STEP * 2) askMore(chat, view);
}

/** @param {Chat} chat */
export function loadEarlier(chat, view, hidden, cx, scrollTop = 0) {
  if (chat.ui.stuck) chat.ui.seenId = lastIdOf(view.items);
  chat.ui.stuck = false;
  chat.ui.away = Math.max(chat.ui.away, 1);
  chat.ui.anchor = anchorFor(chat, view, scrollTop);
  if (hidden > 0) {
    widen(chat, view, hidden);
    prefetch(chat, view);
    stepAnchor(chat, cx);
    cx.notify();
    return;
  }
  chat.ui.waiting = true;
  askMore(chat, view);
}

/** @param {Chat} chat */
export function resumeLoad(chat, view) {
  if (!chat.ui.waiting) return false;
  const { hidden } = windowOf(chat, view);
  if (hidden > 0) {
    chat.ui.waiting = false;
    widen(chat, view, hidden);
    prefetch(chat, view);
    return true;
  }
  if (view.chat.more === true) return false;
  chat.ui.waiting = false;
  chat.ui.anchor = null;
  return false;
}

/** @param {Chat} chat */
export function stepAnchor(chat, cx) {
  const { anchor } = chat.ui;
  if (anchor === null || chat.ui.waiting) return;
  const items = windowOf(chat, chat.derive()).items;
  const at = items.findIndex(
    (item) => item.id === (anchor.phase === 1 ? anchor.last : anchor.first)
  );
  if (at < 0 || chat.ui.stuck) {
    chat.ui.anchor = null;
    return;
  }
  chat.scroll.scroll_to_item(HEAD_ROWS + at);
  const again = anchor.phase === 1 && anchor.edge === "top";
  chat.ui.anchor = again ? { ...anchor, phase: 2 } : null;
  if (!again) return;
  cx.timer.after(FRAME_MS, (later) => {
    const next = later ?? cx;
    stepAnchor(chat, next);
    next.notify();
  });
}
