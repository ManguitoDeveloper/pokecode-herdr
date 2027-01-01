/** @import { Chat } from "../chat.js" */
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { shield } from "../../../shared/ui/glass.js";
import { DOCK_GAP, DOCK_PAD } from "../../../shared/ui/composer-box.js";
import { renderUsageBanner } from "../../usage/components/card.js";
import { DOCKED_KINDS } from "../chat.constants.js";
import { statusKind } from "../chat.model.js";
import { act, askOf, moveAsk, showRequest } from "../controllers/asks.js";
import { askState } from "../controllers/ask-state.js";
import { docks, heldLineOf } from "../controllers/held.js";
import { aimOn } from "../controllers/ask-aim.js";
import { steadyCard, touchCard } from "../controllers/ask-claim.js";
import { leaveAsk } from "../controllers/ask-keyboard.js";
import {
  followArea,
  followColumn,
  followLines,
  followList,
  followScroll,
  measureAsk,
} from "../controllers/ask-room.js";
import { crampedAt } from "../utils/held-doc.js";
import { usageState } from "../utils/page-state.js";
import { lostAnswerOf } from "../utils/lost-answer.js";
import { blockedLine, downLine, notFollowingLine, staleLine, workingLine } from "./status-lines.js";
import { renderAsk } from "./ask-cards.js";
import { heldLine, lostLine } from "./line-cards.js";
import { walkOverhang } from "./cards.js";

/** @param {Chat} chat */
function cardOf(chat, view, ask) {
  const turn = chat.askUi.turn;
  const current = (run) => (first, cx) => {
    if (chat.askUi.turn === turn) run(first, cx);
  };
  const state = { ...askState(chat, view, ask), mascot: view.chip?.mascot };
  return renderAsk(state, {
    move: current((index, cx) => moveAsk(chat, view, ask, index, cx)),
    touch: (cx) => touchCard(chat, view, ask, cx),
    act: current((action, cx) => act(chat, view, ask, action, cx)),
    leave: (cx) => leaveAsk(chat, view, ask, cx),
    room: (size, cx) => measureAsk(chat, view, ask, size, cx),
    list: (size, cx) => followList(chat, size, cx),
    scrolled: (cx) => followScroll(chat, cx),
    aim: aimOn(chat),
  });
}

/** @param {Chat} chat */
function statusLine(chat, view, paint, line) {
  const { handlers = {} } = chat.props;
  const lines = {
    down: () => downLine(paint, view, handlers),
    blocked: () => blockedLine(paint, (cx) => showRequest(chat, handlers, cx)),
    working: () => workingLine(paint, view, chat.props.look, Date.now(), chat.props.walker),
  };
  return lines[line]();
}

/** @param {Chat} chat */
function bannerBox(chat, paint) {
  const { handlers = {} } = chat.props;
  const banner = renderUsageBanner(usageState(chat, paint), {
    open: (cx) => handlers.page?.("usage", cx),
    dismiss: (tier, cx) => handlers.dismiss?.(tier, cx),
  });
  return v_flex()
    .id("chat-dock-banner")
    .flex_none()
    .on_size_change((size) => (chat.askBanner = size.height))
    .child(banner);
}

function partsOf(chat, view) {
  const ask = askOf(chat, view);
  const status = statusKind(view.connected, view.meta);
  return {
    ask,
    line: status === "down" && ask?.kind === "engine" ? null : status,
    ended: heldLineOf(chat, view),
    lost: lostAnswerOf(view),
    cramped: crampedAt(ask, chat.askArea),
  };
}

/** @param {Chat} chat */
function watchCard(chat, view, { ask, line, ended, lost }) {
  if (ask === null) return;
  steadyCard(chat, view, ask);
  if (!ask.held) return;
  const seen = [ended?.text, lost?.text, view.stale, view.tailBlocked, line, chat.askBanner];
  followLines(chat, view, ask, seen.join("|"));
}

/** @param {Chat} chat */
function above(chat, paint, { ended, lost }) {
  return [
    ...(ended === null ? [] : [heldLine(chat, ended, paint)]),
    ...(lost === null ? [] : [lostLine(chat, lost, paint)]),
  ];
}

/** @param {Chat} chat */
function below(chat, view, paint, { ask, line }) {
  const { handlers = {} } = chat.props;
  const repeats = line === "blocked" && Boolean(ask?.held);
  return [
    ...(view.stale !== null && !view.tailBlocked ? [staleLine(paint, view.stale)] : []),
    ...(view.tailBlocked === true && line !== "down" ? [notFollowingLine(paint, handlers)] : []),
    ...(line === null || repeats ? [] : [statusLine(chat, view, paint, line)]),
    bannerBox(chat, paint),
  ];
}

/** @param {Chat} chat */
export function dock(chat, view, paint) {
  const parts = partsOf(chat, view);
  const { ask, line, cramped } = parts;
  watchCard(chat, view, parts);
  const overhang = line === "working" ? walkOverhang(view.chip?.mascot, paint.reduceMotion) : 0;
  return v_flex()
    .min_h_0()
    .overflow_hidden()
    .px(DOCK_PAD)
    .pb(DOCK_GAP)
    .gap(DOCK_GAP)
    .when(overhang > 0, (el) => el.pt(overhang))
    .when(!cramped, (el) => el.children(above(chat, paint, parts)))
    .when(ask !== null, (el) => el.child(cardOf(chat, view, ask)))
    .when(!cramped, (el) => el.children(below(chat, view, paint, parts)));
}

const covered = (chat, view, kind) =>
  DOCKED_KINDS.includes(kind) && Boolean(askOf(chat, view)?.held);

/** @param {Chat} chat */
function column(chat, body) {
  return v_flex()
    .id("chat-column")
    .flex_1()
    .min_h_0()
    .overflow_hidden()
    .on_size_change((size, cx) => followColumn(chat, size.height, cx))
    .child(body);
}

/** @param {Chat} chat */
export function chatArea(chat, view, paint, kind, body) {
  return v_flex()
    .id("chat-area")
    .flex_1()
    .min_h_0()
    .overflow_hidden()
    .on_size_change((size, cx) => followArea(chat, view, askOf(chat, view), size.height, cx))
    .child(column(chat, covered(chat, view, kind) ? div() : body()))
    .when(docks(chat, view, kind), (el) =>
      el.child(dock(chat, view, paint).on_mouse_down("left", shield))
    );
}
