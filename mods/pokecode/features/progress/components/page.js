import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { DEFAULT_MASCOT } from "../../../shared/lib/harness/harness.js";
import { mascotPicture } from "../../../shared/lib/harness/mascot-art.js";
import { expBlock } from "../../../shared/ui/hp-bar/hp-bar.js";
import { BUCKETS, STATUS_ICONS } from "../progress.model.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { palette, textOf } from "../../../shared/ui/text.js";

export const SECTIONS = Object.freeze({
  running: "Running now",
  tasks: "Session tasks",
  yourCall: "Your call",
});
export const COLUMNS = Object.freeze({
  step: { number: "#", title: "Step", status: "Status" },
  task: { title: "Task", status: "Status" },
  call: { number: "#", title: "Decision", status: "Default if you say nothing" },
});
export const MESSAGES = Object.freeze({
  noChat: { title: "No chat in this tab", text: "Open a chat tab to see its progress." },
  loading: { title: "Looking for this chat's work", text: "One moment." },
  none: {
    title: "No work table yet",
    text: "It shows up when this chat writes a plan or a checklist.",
  },
  missing: "The checklist moved or was deleted",
  next: "Next:",
  empty: "Nothing here yet",
  doneCollapsed: (name, count) => `${name}: ${count} done`,
});

export const DONE_LIMIT = 30;

const PAGE_PAD = 12;
const SECTION_GAP = 14;
const TABLE_GAP = 2;
const ROW_PAD = 6;
const ICON = 16;
const LEGEND_HEIGHT = SIZES.hintChip + 4;
const NUMBER_WIDTH = 32;
const STATUS_WIDTH = 170;
const FACE = 28;
const HELPER_ROW = 36;
const CARD_PAD = 24;
const CARD_TEXT_WIDTH = 280;
const CARD_GAP = 10;
const HEADER_GAP = 6;

const sectionLabel = ({ fonts, t }, label) => textOf(fonts, "pixel", TYPE.pixel.card, t.t3, label);
const hint = ({ fonts, t }, message) => textOf(fonts, "body", 12, t.t3, message);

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
    .h(LEGEND_HEIGHT)
    .px(ROW_PAD)
    .gap(4)
    .rounded(SIZES.radius.hint)
    .bg(t.raise2)
    .child(statusIcon(ctx, bucket))
    .child(
      textOf(fonts, "pixel", TYPE.pixel.card, t.t2, STATUS_ICONS[bucket].word).whitespace_nowrap()
    );
}

function legend(ctx) {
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

function phaseTables(ctx, phase) {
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

function yourCall(ctx, rows) {
  if (rows.length === 0) return null;
  return v_flex()
    .id("progress-your-call")
    .w_full()
    .gap(TABLE_GAP)
    .child(sectionLabel(ctx, SECTIONS.yourCall))
    .child(headerCells(ctx, COLUMNS.call))
    .children(rows.map((row) => callRow(ctx, row)));
}

function helperRow(ctx, helper, handlers) {
  const { fonts, t } = ctx;
  const open = handlers?.openHelper;
  return h_flex()
    .id(`progress-helper-${helper.key}`)
    .w_full()
    .h(HELPER_ROW)
    .items_center()
    .px(ROW_PAD)
    .gap(SIZES.space[1])
    .rounded(SIZES.radius.chip)
    .when(helper.face !== null && helper.face !== undefined, (el) =>
      el.child(image(helper.face.path).flex_none().w(FACE).h(FACE))
    )
    .child(textOf(fonts, "pixel", TYPE.pixel.card, t.t2, helper.label).flex_none())
    .child(textOf(fonts, "body", 12, t.t1, helper.text).flex_1().min_w_0().truncate())
    .child(textOf(fonts, "mono", 11.5, t.t3, helper.time).flex_none())
    .when(Boolean(open), (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_event, cx) => open(helper.key, cx))
    );
}

function runningNow(ctx, helpers, handlers) {
  if (!Array.isArray(helpers) || helpers.length === 0) return null;
  return v_flex()
    .id("progress-running")
    .w_full()
    .gap(TABLE_GAP)
    .child(sectionLabel(ctx, SECTIONS.running))
    .children(helpers.map((helper) => helperRow(ctx, helper, handlers)));
}

function topicChip(ctx, topic, label, active, handlers) {
  const { fonts, t } = ctx;
  const pick = handlers?.topic;
  return h_flex()
    .id(`progress-topic-${topic}`)
    .flex_none()
    .items_center()
    .h(LEGEND_HEIGHT)
    .px(ROW_PAD)
    .rounded(SIZES.radius.hint)
    .bg(active ? t.selected : t.raise2)
    .child(textOf(fonts, "pixel", TYPE.pixel.card, active ? t.t1 : t.t2, label).whitespace_nowrap())
    .when(Boolean(pick), (el) => el.cursor_pointer().on_click((_event, cx) => pick(topic, cx)));
}

function topicChips(ctx, model, handlers) {
  if (model.topics.length < 2) return null;
  return h_flex()
    .id("progress-topics")
    .w_full()
    .flex_wrap()
    .gap(SIZES.space[0] * 2)
    .children(
      model.topics.map((topic) =>
        topicChip(ctx, topic, model.labels?.[topic] ?? topic, topic === model.topic, handlers)
      )
    );
}

function nextLine(ctx, next) {
  if (next === null) return null;
  return textOf(ctx.fonts, "body", 12.5, ctx.t.t1, `${MESSAGES.next} ${next}`);
}

function stateCard(ctx, { title, text, art = null }) {
  const { fonts, t } = ctx;
  return v_flex()
    .id("progress-state")
    .flex_1()
    .min_h_0()
    .items_center()
    .justify_center()
    .gap(CARD_GAP)
    .p(CARD_PAD)
    .when(art !== null, (el) => el.child(image(art.path).w(art.size[0]).h(art.size[1])))
    .child(textOf(fonts, "pixel", TYPE.pixel.label, t.t1, title).text_center())
    .child(textOf(fonts, "body", TYPE.body.name, t.t2, text).max_w(CARD_TEXT_WIDTH).text_center());
}

function tasksTable(ctx, tasks) {
  return table(ctx, {
    id: "progress-tasks",
    label: SECTIONS.tasks,
    labels: COLUMNS.task,
    rows: tasks,
    prefix: "progress-task",
  });
}

function headerText(ctx, model) {
  const text = textOf(
    ctx.fonts,
    "pixel",
    TYPE.pixel.card,
    ctx.t.t1,
    model.header === "" ? MESSAGES.empty : model.header
  );
  const { count } = model;
  if (count === null) return text;
  const { done, total } = count;
  return v_flex()
    .gap(HEADER_GAP)
    .child(text)
    .child(expBlock({ ratio: done / total, done, total }));
}

function sections(ctx, state, model, handlers) {
  return [
    headerText(ctx, model),
    topicChips(ctx, model, handlers),
    model.approval === null ? null : hint(ctx, model.approval),
    model.missing ? hint(ctx, MESSAGES.missing) : null,
    runningNow(ctx, state.helpers, handlers),
    legend(ctx),
    ...model.phases.flatMap((phase) => phaseTables(ctx, phase)),
    yourCall(ctx, model.yourCall),
    tasksTable(ctx, model.tasks),
    model.notes.length === 0
      ? null
      : v_flex()
          .gap(2)
          .children(model.notes.map((note) => hint(ctx, note))),
    nextLine(ctx, model.next),
  ].filter((section) => section !== null);
}

function page(ctx, state, model, handlers) {
  return v_flex()
    .id("progress-page")
    .flex_1()
    .min_w_0()
    .overflow_y_scrollbar()
    .when(Boolean(state.scroll), (el) => el.track_scroll(state.scroll))
    .p(PAGE_PAD)
    .gap(SECTION_GAP)
    .children(sections(ctx, state, model, handlers));
}

export function renderProgressPage(state, handlers) {
  const ctx = palette(state);
  if (ctx.t === null) return div();
  const art = () => mascotPicture(state.mascot ?? DEFAULT_MASCOT, "sleep");
  if (state.hasChat === false) return stateCard(ctx, { ...MESSAGES.noChat, art: art() });
  const model = state.progress ?? null;
  if (model === null) return stateCard(ctx, MESSAGES.loading);
  if (model.kind === "none") return stateCard(ctx, { ...MESSAGES.none, art: art() });
  return page(ctx, state, model, handlers);
}
