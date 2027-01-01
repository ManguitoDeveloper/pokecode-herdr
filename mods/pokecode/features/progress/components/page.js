import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { DEFAULT_MASCOT } from "../../../shared/lib/harness/harness.js";
import { mascotPicture } from "../../../shared/lib/harness/mascot-art.js";
import { expBlock } from "../../../shared/ui/hp-bar/hp-bar.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { palette, textOf } from "../../../shared/ui/text.js";
import { MESSAGES, SECTIONS } from "../utils/copy.js";
import {
  beginDraw,
  pickedMark,
  silentNotice,
  stateCard,
  stateContent,
  unsavedNotice,
} from "./states.js";
import {
  CHIP_HEIGHT,
  hint,
  legend,
  phaseTables,
  sectionLabel,
  tasksTable,
  yourCall,
} from "./tables.js";

const PAGE_PAD = 12;
const SECTION_GAP = 14;
const TABLE_GAP = 2;
const ROW_PAD = 6;
const FACE = 28;
const HELPER_ROW = 36;
const HEADER_GAP = 6;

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
    .h(CHIP_HEIGHT)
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
    silentNotice(ctx, model),
    pickedMark(ctx, model, handlers),
    unsavedNotice(ctx, model),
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

function scrollPage(ctx, state, children) {
  return v_flex()
    .id("progress-page")
    .flex_1()
    .min_w_0()
    .overflow_y_scrollbar()
    .when(Boolean(state.scroll), (el) => el.track_scroll(state.scroll))
    .p(PAGE_PAD)
    .gap(SECTION_GAP)
    .children(children);
}

function cardPage(ctx, state, model, handlers, content) {
  const above =
    model === null
      ? []
      : [silentNotice(ctx, model), pickedMark(ctx, model, handlers), unsavedNotice(ctx, model)];
  return scrollPage(ctx, state, [
    ...above.filter((part) => part !== null),
    stateCard(ctx, content, handlers),
  ]);
}

export function renderProgressPage(state, handlers) {
  const ctx = { ...palette(state), focus: state.focus ?? null };
  if (ctx.t === null) return div();
  beginDraw(ctx.focus, state.scroll);
  const art = () => mascotPicture(state.mascot ?? DEFAULT_MASCOT, "sleep");
  if (state.hasChat === false)
    return cardPage(ctx, state, null, handlers, { ...MESSAGES.noChat, art: art() });
  const model = state.progress ?? null;
  if (model === null) {
    const late = state.engineSilent ? { text: MESSAGES.noEngine } : {};
    return cardPage(ctx, state, null, handlers, { ...MESSAGES.loading, ...late });
  }
  if (model.kind === "none")
    return cardPage(ctx, state, model, handlers, { ...stateContent(model), art: art() });
  return scrollPage(ctx, state, sections(ctx, state, model, handlers));
}
