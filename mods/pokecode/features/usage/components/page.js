import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { expBlock, expTrack } from "../../../shared/ui/hp-bar/hp-bar.js";
import { palette, textOf } from "../../../shared/ui/text.js";
import { formatTokens } from "../../../shared/utils/format.js";
import {
  chatRows,
  dayBars,
  dayKey,
  otherRows,
  shownLimits,
  sourceLine,
  todayTokens,
} from "../usage.model.js";
import { DEFAULT_ID, harnessOf, mascotIdOf } from "../../../shared/lib/harness/harness.js";
import { limitRow, limitsBlock, nowOf, toolsOf } from "./card.js";
import { HISTORY_HEADING, toolHeader, toolSection } from "./tool-section.js";

export const SECTIONS = Object.freeze({
  others: "Other limits",
  today: "Today",
  days: "Last 14 days",
  chats: "Chats in this space",
});
const TODAY_STATS = Object.freeze([
  { key: "input", label: "in" },
  { key: "output", label: "out" },
  { key: "cacheRead", label: "cache reads" },
]);
export const MESSAGES = Object.freeze({
  waiting: "Waiting for usage",
  noChats: "No chats in this space yet",
  noLimits: "No limits yet",
  limitsSource: "Limits come from /usage for the signed-in account",
  limitsRefresh: "refreshed every 5 min while this page is open",
  approximate: "Token counts are approximate",
  reading: "Reading history…",
  hidden: (kinds) => `Chat engine hid unknown item kinds: ${kinds}`,
});
export const DAYS_SHOWN = 14;
const HIDDEN_SHOWN = 3;

const PAGE_PAD = 12;
const SECTION_GAP = 14;
const DAY_ROW = 18;
const CHAT_ROW = 28;
const DAY_LABEL_WIDTH = 46;
const VALUE_WIDTH = 44;

const WATCH_ARGS = Object.freeze({
  off: Object.freeze({ on: false }),
  card: Object.freeze({ on: true }),
  page: Object.freeze({ on: true, page: true }),
});

function watchMode(wanted, page) {
  if (!wanted) return "off";
  if (page) return "page";
  return "card";
}

function watchArgs(mode, harness) {
  if (harness === undefined) return WATCH_ARGS[mode];
  return { ...WATCH_ARGS[mode], harness };
}

export function createUsageWatch(request) {
  const modes = new Map();
  return {
    sync(wanted, { page = false, harness = undefined } = {}) {
      const next = watchMode(wanted, page);
      const before = modes.get(harness) ?? "off";
      if (next === before) return;
      modes.set(harness, next);
      Promise.resolve(request("watchUsage", watchArgs(next, harness))).catch(() => {
        modes.set(harness, before);
      });
    },
    reset() {
      modes.clear();
    },
    active: () => [...modes.values()].some((mode) => mode !== "off"),
  };
}

function hiddenLine(hidden) {
  const names = [...(hidden?.keys() ?? [])];
  if (names.length === 0) return [];
  const more = names.length - HIDDEN_SHOWN;
  const shown = names.slice(0, HIDDEN_SHOWN).join(", ");
  if (more <= 0) return [MESSAGES.hidden(shown)];
  return [MESSAGES.hidden(`${shown} and ${more} more`)];
}

function limitsLine(state) {
  const source = sourceLine(shownLimits(state.limits));
  if (source === "") return `${MESSAGES.noLimits} · ${MESSAGES.limitsSource}`;
  return `${source} · ${MESSAGES.limitsRefresh}`;
}

export function noteLines(state) {
  return [limitsLine(state), MESSAGES.approximate, ...hiddenLine(state.hidden)];
}

function sectionLabel({ fonts, t }, label) {
  return textOf(fonts, "pixel", TYPE.pixel.card, t.t3, label);
}

function hint({ fonts, t }, message) {
  return textOf(fonts, "body", 12, t.t3, message);
}

function othersSection(ctx, state) {
  const rows = otherRows(state.limits, nowOf(state));
  if (rows.length === 0) return null;
  return v_flex()
    .gap(6)
    .child(sectionLabel(ctx, SECTIONS.others))
    .children(rows.map((row) => limitRow(ctx, row)));
}

function todaySection(ctx, state) {
  const { fonts, t } = ctx;
  const section = v_flex().gap(6).child(sectionLabel(ctx, SECTIONS.today));
  if (!state.usage) return section.child(hint(ctx, MESSAGES.waiting));
  const today = todayTokens(state.usage.days, dayKey(nowOf(state)));
  return section.child(
    h_flex()
      .gap(SIZES.space[3])
      .children(
        TODAY_STATS.map(({ key, label }) =>
          v_flex()
            .child(textOf(fonts, "mono", 13, t.t1, formatTokens(today[key])))
            .child(textOf(fonts, "body", 11.5, t.t3, label))
        )
      )
  );
}

function dayRow(ctx, bar) {
  const { fonts, t } = ctx;
  const ink = bar.today ? t.t1 : t.t3;
  return h_flex()
    .h(DAY_ROW)
    .flex_none()
    .items_center()
    .gap(SIZES.space[1])
    .child(
      textOf(fonts, "mono", 11.5, ink, `${bar.weekday} ${bar.label}`).w(DAY_LABEL_WIDTH).flex_none()
    )
    .child(
      div()
        .flex_1()
        .child(expTrack({ ratio: bar.ratio }))
    )
    .child(textOf(fonts, "mono", 11.5, ink, bar.text).w(VALUE_WIDTH).flex_none().text_right());
}

function daysSection(ctx, state) {
  const section = v_flex().gap(4).child(sectionLabel(ctx, SECTIONS.days));
  if (!state.usage) return section.child(hint(ctx, MESSAGES.waiting));
  const bars = dayBars(state.usage.days, DAYS_SHOWN, dayKey(nowOf(state)));
  return section.children(bars.map((bar) => dayRow(ctx, bar)));
}

function chatRow(ctx, row, handlers) {
  const { fonts, t } = ctx;
  const meta = row.cacheRead > 0 ? `${row.text} · ${row.cacheText} cached` : row.text;
  const open = handlers?.openChat;
  return h_flex()
    .id(`usage-chat-${row.chat}`)
    .h(CHAT_ROW)
    .flex_none()
    .items_center()
    .gap(SIZES.space[1])
    .px(SIZES.space[1])
    .rounded(SIZES.radius.control)
    .child(textOf(fonts, "body", 13, t.t1, row.title).flex_1().truncate())
    .child(textOf(fonts, "mono", 12, t.t2, meta).flex_none())
    .when(Boolean(open), (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_event, cx) => open(row.chat, cx))
    );
}

function chatsSection(ctx, state, handlers) {
  const section = v_flex().gap(2).child(sectionLabel(ctx, SECTIONS.chats));
  const rows = chatRows(state.usage?.chats, state.chatIds, state.summaries);
  if (rows.length === 0) return section.child(hint(ctx, MESSAGES.noChats));
  return section.children(rows.map((row) => chatRow(ctx, row, handlers)));
}

function indexingRow(ctx, indexing) {
  const ratio = indexing.total > 0 ? Math.min(1, indexing.done / indexing.total) : 0;
  return v_flex()
    .gap(4)
    .child(hint(ctx, MESSAGES.reading))
    .child(expBlock({ ratio, done: indexing.done, total: indexing.total }));
}

export function renderUsagePage(state, handlers) {
  const ctx = palette(state);
  if (ctx.t === null) return div();
  const indexing = state.usage?.indexing ?? null;
  const others = othersSection(ctx, state);
  const tools = toolsOf(state);
  const when = { now: nowOf(state), live: state.live !== false };
  const own = harnessOf(DEFAULT_ID);
  return v_flex()
    .id("usage-page")
    .flex_1()
    .min_w_0()
    .overflow_y_scrollbar()
    .p(PAGE_PAD)
    .gap(SECTION_GAP)
    .when(tools.length > 0, (el) =>
      el.child(toolHeader(ctx, { name: own.name, mascot: mascotIdOf(own) }))
    )
    .child(limitsBlock(state))
    .when(others !== null, (el) => el.child(others))
    .when(tools.length > 0, (el) =>
      el
        .children(tools.map((tool) => toolSection(ctx, tool, when)))
        .child(sectionLabel(ctx, HISTORY_HEADING))
    )
    .child(todaySection(ctx, state))
    .child(daysSection(ctx, state))
    .child(chatsSection(ctx, state, handlers))
    .when(indexing !== null, (el) => el.child(indexingRow(ctx, indexing)))
    .child(
      v_flex()
        .gap(2)
        .children(noteLines(state).map((line) => hint(ctx, line)))
    );
}
