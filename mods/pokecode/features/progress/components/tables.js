import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { textOf } from "../../../shared/ui/text.js";
import { BUCKETS, STATUS_ICONS } from "../progress.model.js";
import { COLUMNS, DONE_LIMIT, MESSAGES, SECTIONS } from "../utils/copy.js";

const TABLE_GAP = 2;
const ROW_PAD = 6;
const ICON = 16;
const NUMBER_WIDTH = 32;
const STATUS_WIDTH = 170;
export const CHIP_HEIGHT = SIZES.hintChip + 4;

export const heading = (element, id, label) =>
  element.id(id).role("heading").accessibility_label(label);
export const sectionLabel = ({ fonts, t }, label) =>
  heading(textOf(fonts, "pixel", TYPE.pixel.card, t.t3, label), `progress-heading-${label}`, label);
export const hint = ({ fonts, t }, message) => textOf(fonts, "body", 12, t.t3, message);

function statusIcon(ctx, bucket) {
  const icon = STATUS_ICONS[bucket];
  if (icon.kind === "svg") return svg(icon.path).flex_none().w(ICON).h(ICON).text_color(ctx.t.t2);
  return image(icon.path).flex_none().w(ICON).h(ICON);
}

function legendChip(ctx, bucket) {
  const { fonts, t } = ctx;
  return h_flex()
    .id(`progress-legend-${bucket}`)
    .flex_none()
    .items_center()
    .h(CHIP_HEIGHT)
    .px(ROW_PAD)
    .gap(4)
    .rounded(SIZES.radius.hint)
    .bg(t.raise2)
    .child(statusIcon(ctx, bucket))
    .child(
      textOf(fonts, "pixel", TYPE.pixel.card, t.t2, STATUS_ICONS[bucket].word).whitespace_nowrap()
    );
}

export function legend(ctx) {
  return h_flex()
    .id("progress-legend")
    .w_full()
    .flex_wrap()
    .gap(SIZES.space[0] * 2)
    .children(BUCKETS.map((bucket) => legendChip(ctx, bucket)));
}

function headerCells(ctx, labels) {
  const { fonts, t } = ctx;
  return h_flex()
    .items_center()
    .px(ROW_PAD)
    .gap(SIZES.space[1])
    .when(labels.number !== undefined, (el) =>
      el.child(
        textOf(fonts, "pixel", TYPE.pixel.card, t.t3, labels.number).w(NUMBER_WIDTH).flex_none()
      )
    )
    .child(textOf(fonts, "pixel", TYPE.pixel.card, t.t3, labels.title).flex_1().min_w_0())
    .child(
      textOf(fonts, "pixel", TYPE.pixel.card, t.t3, labels.status).w(STATUS_WIDTH).flex_none()
    );
}

function stepCell(ctx, row) {
  const { fonts, t } = ctx;
  return v_flex()
    .flex_1()
    .min_w_0()
    .child(textOf(fonts, "body", 12.5, t.t1, row.text))
    .when(row.owner !== "", (el) => el.child(textOf(fonts, "body", 11, t.t3, row.owner)));
}

function statusCell(ctx, row) {
  const { fonts, t } = ctx;
  const words = [row.word, row.note].filter((part) => part !== "").join(" · ");
  return h_flex()
    .w(STATUS_WIDTH)
    .flex_none()
    .items_start()
    .gap(6)
    .child(div().flex_none().pt(1).child(statusIcon(ctx, row.bucket)))
    .when(words !== "", (el) =>
      el.child(textOf(fonts, "body", 11.5, t.t2, words).flex_1().min_w_0())
    );
}

function stepRow(ctx, row, prefix, numbered) {
  const { fonts, t } = ctx;
  return h_flex()
    .id(`${prefix}-${row.id}`)
    .w_full()
    .items_start()
    .px(ROW_PAD)
    .py(3)
    .gap(SIZES.space[1])
    .rounded(SIZES.radius.chip)
    .when(row.bucket === "running", (el) => el.bg(t.selected))
    .when(numbered, (el) =>
      el.child(textOf(fonts, "mono", 11.5, t.t3, row.num).w(NUMBER_WIDTH).flex_none())
    )
    .child(stepCell(ctx, row))
    .child(statusCell(ctx, row));
}

function table(ctx, { id, label, labels, rows, prefix }) {
  if (rows.length === 0) return null;
  const numbered = labels.number !== undefined;
  return v_flex()
    .id(id)
    .w_full()
    .gap(TABLE_GAP)
    .child(sectionLabel(ctx, label))
    .child(headerCells(ctx, labels))
    .children(rows.map((row) => stepRow(ctx, row, prefix, numbered)));
}

function collapsedDone(ctx, phase) {
  return v_flex()
    .id(`progress-${phase.id}-done`)
    .w_full()
    .child(sectionLabel(ctx, MESSAGES.doneCollapsed(phase.name, phase.done.length)));
}

function doneSection(ctx, phase) {
  if (phase.done.length > DONE_LIMIT) return collapsedDone(ctx, phase);
  return table(ctx, {
    id: `progress-${phase.id}-done`,
    label: `${phase.name}: done`,
    labels: COLUMNS.step,
    rows: phase.done,
    prefix: "progress-step",
  });
}

export function phaseTables(ctx, phase) {
  return [
    doneSection(ctx, phase),
    table(ctx, {
      id: `progress-${phase.id}-left`,
      label: `${phase.name}: left`,
      labels: COLUMNS.step,
      rows: phase.left,
      prefix: "progress-step",
    }),
  ].filter((section) => section !== null);
}

function callRow(ctx, row) {
  const { fonts, t } = ctx;
  return h_flex()
    .id(`progress-call-${row.id}`)
    .w_full()
    .items_start()
    .px(ROW_PAD)
    .py(3)
    .gap(SIZES.space[1])
    .child(textOf(fonts, "mono", 11.5, t.t3, row.num).w(NUMBER_WIDTH).flex_none())
    .child(textOf(fonts, "body", 12.5, t.t1, row.decision).flex_1().min_w_0())
    .child(textOf(fonts, "body", 11.5, t.t2, row.fallback).w(STATUS_WIDTH).flex_none());
}

export function yourCall(ctx, rows) {
  if (rows.length === 0) return null;
  return v_flex()
    .id("progress-your-call")
    .w_full()
    .gap(TABLE_GAP)
    .child(sectionLabel(ctx, SECTIONS.yourCall))
    .child(headerCells(ctx, COLUMNS.call))
    .children(rows.map((row) => callRow(ctx, row)));
}

export function tasksTable(ctx, tasks) {
  return table(ctx, {
    id: "progress-tasks",
    label: SECTIONS.tasks,
    labels: COLUMNS.task,
    rows: tasks,
    prefix: "progress-task",
  });
}
