/** @import { ToolUsage } from "../usage.types.js" */
import { h_flex, v_flex } from "gpui-base";
import { mascotImage } from "../../../shared/ui/mascot/mascot.js";
import { textOf } from "../../../shared/ui/text.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { lastSeenText } from "../../../shared/utils/last-seen.js";
import { quotaRows, quotaSeenAt, staleness } from "../usage.model.js";
import { limitRow } from "./card.js";

const TOOL_MESSAGES = Object.freeze({
  untracked: (name) => `Usage not tracked for ${name}`,
  unavailable: (name) => `Usage unavailable for ${name}`,
  waiting: (name) => `Waiting for ${name} usage`,
  empty: "No limits yet",
});

export const HISTORY_HEADING = "Token history is tracked for Claude Code only";

export function toolHeader({ fonts, t }, { name, mascot }) {
  return h_flex()
    .flex_none()
    .items_center()
    .gap(SIZES.space[1])
    .child(mascotImage(mascot, "small"))
    .child(textOf(fonts, "pixel", TYPE.pixel.card, t.t1, name));
}

function note({ fonts, t }, message, color = t.t3) {
  return textOf(fonts, "body", 12, color, message);
}

function statusOf(tool, { now, live }) {
  const { quota, name } = tool;
  if (quota === null) return { text: TOOL_MESSAGES.waiting(name), warn: false };
  if (quota.status === "unavailable") {
    const seenAt = quotaSeenAt(quota, now, false);
    const seen = seenAt === null ? "" : lastSeenText(seenAt);
    const parts = [TOOL_MESSAGES.unavailable(name), seen];
    return { text: parts.filter(Boolean).join(" · "), warn: true };
  }
  if (quota.windows.length === 0) return { text: TOOL_MESSAGES.empty, warn: false };
  const seenAt = quotaSeenAt(quota, now, live);
  if (seenAt !== null) return { text: lastSeenText(seenAt), warn: true };
  return { text: staleness(quota.asOf, now), warn: false };
}

function quotaBody(ctx, tool, when) {
  if (!tool.tracked) return [note(ctx, TOOL_MESSAGES.untracked(tool.name))];
  const rows = quotaRows(tool.quota, when.now).map((row) => limitRow(ctx, row));
  const { text, warn } = statusOf(tool, when);
  if (text === "") return rows;
  return [...rows, note(ctx, text, warn ? ctx.t.amber : ctx.t.t3)];
}

/**
 * @param {any} ctx
 * @param {ToolUsage} tool
 * @param {{ now: number, live: boolean }} when
 */
export function toolSection(ctx, tool, when) {
  return v_flex()
    .id(`usage-tool-${tool.id}`)
    .flex_none()
    .gap(8)
    .child(toolHeader(ctx, tool))
    .children(quotaBody(ctx, tool, when));
}
