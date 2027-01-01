/** @import { Chat } from "../chat.js" */
import { DEFAULT_ID, DEFAULT_MASCOT } from "../../../shared/lib/harness/harness.js";
import { canAnswer, harnessIn, readonlyAsk } from "../utils/harness.js";
import { linkLive, staleSince } from "../../../shared/utils/last-seen.js";
import { TermPane } from "../../terminal/components/pane/pane.js";
import { AgentView, tailArgs } from "../components/agent.view.js";
import { SETTLE_DELAYS, TURNS } from "../chat.constants.js";
import { freshUi, shownOf, statusKind } from "../chat.model.js";
import { shownView } from "../utils/scope.js";
import { safely } from "../../../shared/lib/io/safely.js";
import { syncAsk } from "./asks.js";
import { syncMedia } from "./media.js";
import { fire } from "./request.js";

/** @param {Chat} chat */
export function follow(chat, cx, topic) {
  cx.spawn(async (cx) => {
    while ((await nextOf(chat, topic)) !== null) {
      safely("chat-loop", () => {
        chat.retain(cx);
        chat.pulse.ensure();
      });
      if (chat.props.open) cx.notify();
    }
  });
}

/** @param {Chat} chat */
function nextOf(chat, topic) {
  const { link } = chat.props;
  if (!link) return chat.signal.wait();
  return link.next(topic);
}

/** @param {Chat} chat */
export function waitShown(chat) {
  const { link } = chat.props;
  const chatId = safely("chat-loop", () => chat.derive().chatId) ?? null;
  if (!link || chatId === null) return chat.signal.wait();
  const armed =
    chat.pending?.chatId === chatId && !chat.pending.done ? chat.pending : arm(chat, link, chatId);
  return Promise.race([armed.promise, chat.signal.wait()]);
}

/** @param {Chat} chat */
function arm(chat, link, chatId) {
  const entry = { chatId, done: false, promise: null };
  entry.promise = Promise.resolve(link.next(`chat:${chatId}`)).then((version) => {
    entry.done = true;
    return version;
  });
  chat.pending = entry;
  return entry;
}

/** @param {Chat} chat */
export function reconcileAgent(chat, cx) {
  const { page, agent, link, look, handlers = {} } = chat.props;
  const wanted = page === "agent" ? agent : null;
  if (wanted === null || wanted === undefined) {
    if (chat.agentView === null) return;
    chat.agentView.set_props({ agent: null });
    chat.agentView.release();
    chat.agentView = null;
    cx.notify();
    return;
  }
  const props = {
    agent: wanted,
    link,
    look,
    moving: chat.moving,
    onBack: (cx) => handlers.page?.("chat", cx),
    onOpenFile: handlers.openFile,
    onGoToTab: handlers.goToTab,
  };
  if (chat.agentView !== null) {
    chat.agentView.set_props(props);
    return;
  }
  chat.agentView = cx.new(AgentView, props);
  cx.notify();
}

/** @param {Chat} chat */
export function reconcileWalker(chat, view = chat.derive()) {
  const { walker } = chat.props;
  const mascot = view.chip?.mascot ?? DEFAULT_MASCOT;
  if (!walker || mascot === chat.walkerMascot) return;
  chat.walkerMascot = mascot;
  walker.set_props({ mascot });
}

/** @param {Chat} chat */
export function reconcileShell(chat, cx, view = chat.derive()) {
  const { page, open, parked = false, look, rect, inbox, handlers = {} } = chat.props;
  if (view.shell === null) {
    if (chat.shellView === null) return;
    chat.shellView.set_props({ shell: null });
    chat.shellView.release();
    chat.shellView = null;
    cx.notify();
    return;
  }
  const props = {
    shell: view.shell,
    look,
    rect,
    inbox,
    active: open === true && !parked && page === "chat",
    readOnly: chat.props.readOnly === true,
    isShell: chat.props.isShell,
    onMain: () => handlers.openMain?.(view.chip),
    onLeave: (task) => handlers.leave?.(task),
  };
  if (chat.shellView !== null) {
    chat.shellView.set_props(props);
    return;
  }
  chat.shellView = cx.new(TermPane, props);
  cx.notify();
}

/** @param {Chat} chat */
export function isWorking(chat) {
  return statusKind(true, chat.derive().meta) === "working";
}

/** @param {Chat} chat */
function crumbOf(chat, view) {
  return (
    view.terminal?.crumb ??
    chat.props.crumb ?? { project: view.space?.name ?? "", branch: view.space?.branch ?? null }
  );
}

/** @param {Chat} chat */
export function derive(chat) {
  const { state, link } = chat.props;
  const view = shownView(chat);
  const connected = linkConnected(link);
  const shown = shownOf({
    view,
    state: state ?? { chats: new Map(), summaries: new Map() },
    connected,
    tails: link?.tails ?? null,
  });
  return {
    ...view,
    ...shown,
    meta: waitingMeta(view, shown),
    crumb: crumbOf(chat, view),
    transport: link?.transport?.() ?? null,
    stale: staleOf(shown, link),
    tailBlocked: tailBlocked(shown, link),
  };
}

function waitingMeta(view, { meta, chat }) {
  const harness = harnessIn(view);
  if (view.terminal === null || canAnswer(harness)) return meta;
  if (readonlyAsk(harness, chat.items) === null) return meta;
  return { ...meta, state: "blocked", working: null };
}

function linkConnected(link) {
  if ((link?.status?.() ?? "down") === "down") return false;
  return linkLive(link?.lostAt?.() ?? null, Date.now());
}

function tailBlocked(shown, link) {
  if (shown.tailKey === null) return false;
  return link?.tails?.info(shown.tailKey).blocked === true;
}

function staleOf(shown, link) {
  if (shown.items.length === 0) return null;
  const now = Date.now();
  const lost = link?.lostAt?.() ?? null;
  const gone = staleSince({ live: lost === null, since: lost, now });
  if (gone !== null) return gone;
  if (shown.tailKey === null) return null;
  const info = link?.tails?.info(shown.tailKey);
  if (info === undefined) return null;
  return staleSince({ live: info.live, since: info.since, now, after: info.askedAt });
}

/** @param {Chat} chat */
export function sync(chat) {
  const { link } = chat.props;
  const view = chat.derive();
  if (view.chatId !== chat.watched) {
    if (chat.watched !== null) fire(link, "unwatch", { chat: chat.watched });
    if (view.chatId !== null) fire(link, "watch", { chat: view.chatId, turns: TURNS });
    chat.watched = view.chatId;
  }
  if (view.uiKey !== chat.ui.key) chat.ui = freshUi(view.uiKey);
  const unread = view.meta?.unread === true || view.meta?.state === "done";
  if (unread && !chat.ui.seenSent && chat.props.open) {
    chat.ui.seenSent = true;
    fire(link, "seen", { chat: view.chatId });
  }
  if (!unread) chat.ui.seenSent = false;
  syncTail(chat, view);
  syncAsk(chat, view);
  syncMedia(chat, view);
}

function refOf(view) {
  const ref = view.terminal?.ref;
  const { id } = harnessIn(view);
  if (!ref || id === DEFAULT_ID) return ref;
  return { ...ref, harness: id };
}

/** @param {Chat} chat */
function syncTail(chat, view) {
  const { link, open, page } = chat.props;
  const wanted = open && page === "chat" && link ? tailArgs(refOf(view), link) : null;
  if (wanted === null) {
    chat.tailer.stop();
    return;
  }
  chat.tailer.start(link, wanted, view.terminal.address);
}

/** @param {Chat} chat */
export function trackTail(chat, items) {
  const last = items[items.length - 1];
  if (last === undefined || last.id === chat.ui.lastId) return;
  chat.ui.lastId = last.id;
  if (last.type !== "user") return;
  chat.ui.stuck = true;
  chat.ui.away = 0;
}

/** @param {Chat} chat */
export function settle(chat, view, cx) {
  if (chat.ui.settled || !chat.props.open || view.items.length === 0) return;
  chat.ui.settled = true;
  repaint(chat, cx, chat.ui.key, 0);
}

/** @param {Chat} chat */
function repaint(chat, cx, key, pass) {
  if (pass >= SETTLE_DELAYS.length) return;
  cx.timer.after(SETTLE_DELAYS[pass], (later) => {
    if (chat.ui.key !== key) return;
    const view = later ?? cx;
    if (chat.ui.stuck) chat.ui.pass = pass + 1;
    view.notify();
    repaint(chat, view, key, pass + 1);
  });
}
