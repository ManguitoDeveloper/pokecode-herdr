import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { ownsWheel, shield } from "../../../shared/ui/glass.js";
import { closeMark, pixelText, usageBlock } from "../../../shared/ui/hp-bar/hp-bar.js";
import { FULL_LEFT, usageHp } from "../../../shared/ui/hp-bar/hp-bar.model.js";
import { palette, textOf } from "../../../shared/ui/text.js";
import { MOTION, SIZES } from "../../../shared/theme/tokens.js";
import { DEFAULT_ID, harnessOf } from "../../../shared/lib/harness/harness.js";
import {
  accountLine,
  flagged,
  limitsLastSeen,
  quotaWorst,
  windowRows,
  worstOf,
  worstWindow,
} from "../usage.model.js";
import { toolsNow } from "../controllers/tool-usage.js";

export const DEFAULT_BANNER_AT = 75;

const BANNER_PAD = 10;
const DISMISS = 24;
const TEXT_SCALE = 1.5;
const ROW_GAP = 4;
const CARD_GAP = 8;
const CARD_PAD_Y = 6;
const TEXT_JOIN = "  ";
const FOOTER_EMPTY = "No limits yet";
const DISMISS_LABEL = "Dismiss usage banner";

export function nowOf(state) {
  return state.now ?? Date.now();
}

const headText = (row, title) =>
  [title, row.tokenText, row.reset].filter((part) => part !== "").join(TEXT_JOIN);

function limitHead(text, maxWidth, trailing) {
  return h_flex()
    .w_full()
    .items_center()
    .justify_between()
    .child(
      div()
        .flex_1()
        .min_w_0()
        .overflow_hidden()
        .child(pixelText(text, { scale: TEXT_SCALE, maxWidth }))
    )
    .when(trailing !== null, (el) => el.child(trailing));
}

function rowLabel(row, title, hp) {
  const parts = [title, row.tokenText, row.reset];
  if (hp.left !== null) parts.push(`${hp.left} of ${FULL_LEFT} left`);
  return parts.filter((part) => part !== "").join(", ");
}

export function limitRow(ctx, row, { title = row.label, maxWidth = null, trailing = null } = {}) {
  const hp = usageHp(row);
  return v_flex()
    .w_full()
    .flex_none()
    .gap(ROW_GAP)
    .accessibility_label(rowLabel(row, title, hp))
    .child(limitHead(headText(row, title), maxWidth, trailing))
    .child(usageBlock({ hp, mode: ctx.mode }));
}

function cardFooter(t, fonts, limits, now, live) {
  const stale = limitsLastSeen(limits, now, live) !== null;
  return textOf(
    fonts,
    "body",
    11,
    stale ? t.amber : t.t3,
    accountLine(limits, now, live) || FOOTER_EMPTY
  ).truncate();
}

export function limitsBlock(state) {
  const ctx = palette(state);
  const { t, fonts } = ctx;
  if (t === null) return div();
  const now = nowOf(state);
  const rows = windowRows(state.limits, now, state.usage?.days ?? null);
  return v_flex()
    .gap(CARD_GAP)
    .children(rows.map((row) => limitRow(ctx, row)))
    .child(cardFooter(t, fonts, state.limits, now, state.live !== false));
}

export function cardVisible(state) {
  if (state.chatOpen === true) return false;
  if (state.cardWhenHidden === false) return false;
  return worstWindow(state.limits, nowOf(state)) !== null;
}

const dismissedKeys = (dismissed) =>
  String(dismissed ?? "")
    .split(",")
    .filter(Boolean);

function due(row, bannerAt) {
  return row !== null && (row.pct >= bannerAt || flagged(row));
}

export function bannerVisible(
  limits,
  dismissedTier,
  bannerAt = DEFAULT_BANNER_AT,
  now = Date.now()
) {
  const worst = worstWindow(limits, now);
  return due(worst, bannerAt) && !dismissedKeys(dismissedTier).includes(worst.tier);
}

export function toolsOf(state) {
  return state.tools ?? toolsNow();
}

function warningFor(state, tools, now) {
  const bannerAt = state.bannerAt ?? DEFAULT_BANNER_AT;
  const claude = worstWindow(state.limits, now, state.usage?.days ?? null);
  const named = tools.length > 0 ? `${harnessOf(DEFAULT_ID).name} ` : "";
  const candidates = [
    { row: claude, name: named, key: claude?.tier },
    ...tools
      .filter((tool) => tool.tracked)
      .map((tool) => {
        const row = quotaWorst(tool.quota, now, state.live !== false);
        return { row, name: `${tool.name} `, key: `${tool.id}.${row?.tier}` };
      }),
  ];
  const dismissed = dismissedKeys(state.dismissedTier);
  return worstOf(
    candidates.filter(({ row, key }) => due(row, bannerAt) && !dismissed.includes(key)),
    (candidate) => candidate.row
  );
}

export function renderUsageCard(state, handlers) {
  const ctx = palette(state);
  if (ctx.t === null) return div();
  const { usageCard } = SIZES;
  const rect = state.rect ?? null;
  const rows = windowRows(state.limits, nowOf(state), state.usage?.days ?? null);
  const maxWidth = usageCard.width - BANNER_PAD * 2;
  return ownsWheel(v_flex())
    .flex_none()
    .w(usageCard.width)
    .h(usageCard.height)
    .px(BANNER_PAD)
    .py(CARD_PAD_Y)
    .gap(CARD_GAP)
    .id("usage-card")
    .cursor_pointer()
    .on_mouse_down("left", shield)
    .opacity(state.opacity ?? 1)
    .when(state.reduceMotion !== true, (el) =>
      el.transition("opacity", { duration: MOTION.usageFadeMs, easing: "ease-out" })
    )
    .when(rect !== null, (el) => el.absolute().left(rect.left).top(rect.top))
    .on_click((_event, cx) => handlers?.open?.(cx))
    .children(rows.map((row) => limitRow(ctx, row, { maxWidth })));
}

function dismissButton(t, value, handlers) {
  return div()
    .id("usage-banner-dismiss")
    .w(DISMISS)
    .h(DISMISS)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.control)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .accessibility_label(DISMISS_LABEL)
    .on_click((_event, cx) => {
      cx.stop_propagation();
      handlers?.dismiss?.(value, cx);
    })
    .child(closeMark());
}

function dismissalOf(state, tools, key) {
  if (tools.length === 0) return key;
  return [...new Set([...dismissedKeys(state.dismissedTier), key])].join(",");
}

export function renderUsageBanner(state, handlers) {
  const ctx = palette(state);
  const { t } = ctx;
  if (t === null) return div();
  const tools = toolsOf(state);
  const warning = warningFor(state, tools, nowOf(state));
  if (warning === null) return div();
  const row = limitRow(ctx, warning.row, {
    title: `${warning.name}${warning.row.label} usage`,
    trailing: dismissButton(t, dismissalOf(state, tools, warning.key), handlers),
  });
  return v_flex()
    .id("usage-banner")
    .w_full()
    .h(SIZES.usageCard.banner)
    .flex_none()
    .px(BANNER_PAD)
    .justify_center()
    .cursor_pointer()
    .on_click((_event, cx) => handlers?.open?.(cx))
    .child(row);
}
