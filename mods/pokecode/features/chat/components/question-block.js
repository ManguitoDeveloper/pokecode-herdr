import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { glyph } from "../../../shared/ui/bands.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { hasPreview } from "../utils/ask-notes.js";
import { headersOf, isPaged, pageOf } from "../utils/ask-pages.js";
import { pageTabs } from "./ask-tabs.js";
import {
  COMMAND_MAX,
  GAP,
  ROW_H,
  TIGHT,
  body,
  chip,
  ink,
  metaLine,
  monoLines,
  muted,
  small,
  textField,
  well,
} from "./ask-text.js";

export const QUESTION_LEAD = 2;

const MARK = 12;
const FIT_PX = 0.5;

function markShape(multi, paint) {
  if (multi)
    return {
      radius: SIZES.radius.skin / 2,
      inner: () =>
        glyph("check", [MARK - 4, MARK - 4], ink(paint))
          .absolute()
          .left(2)
          .top(2),
    };
  return {
    radius: SIZES.radius.pill,
    inner: () =>
      div()
        .absolute()
        .left(3)
        .top(3)
        .w(MARK - 8)
        .h(MARK - 8)
        .rounded(SIZES.radius.pill)
        .bg(ink(paint)),
  };
}

function mark(multi, on, paint) {
  const shape = markShape(multi, paint);
  return div()
    .relative()
    .flex_none()
    .w(MARK)
    .h(MARK)
    .rounded(shape.radius)
    .border(1)
    .border_color(ink(paint))
    .when(on, (el) => el.child(shape.inner()));
}

function optionRow(row, question, { form, shell, paint }) {
  const option = question.options[row.o];
  const on = (form.picks[row.q] ?? []).includes(row.o);
  const label = v_flex()
    .flex_1()
    .min_w_0()
    .child(body(option.label, TYPE.body.name, paint))
    .when(Boolean(option.description), (el) => el.child(metaLine(option.description, paint)));
  return shell(row)
    .child(mark(question.multiSelect === true, on, paint))
    .child(label);
}

function otherRow(row, question, { state, form, shell, paint }) {
  const on = form.other[row.q] === true;
  return shell(row)
    .child(mark(question.multiSelect === true, on, paint))
    .child(body(row.label, TYPE.body.name, paint))
    .when(on, (el) =>
      el.child(textField(state.inputs?.other?.[row.q], ROW_H - TIGHT, paint, "Your own answer"))
    );
}

const ROW_VIEWS = { option: optionRow, other: otherRow };

function previewOf(question, q, { rows, state, form }) {
  const focused = rows[state.index];
  const at = focused?.kind === "option" && focused.q === q ? focused.o : (form.picks[q] ?? [])[0];
  const preview = question.options?.[at]?.preview;
  return typeof preview === "string" ? preview : null;
}

function notesField(state, q, paint) {
  return h_flex()
    .items_center()
    .gap(GAP)
    .child(small("Notes", paint, muted(paint)))
    .child(textField(state.inputs?.notes?.[q], ROW_H - TIGHT, paint, "Notes"));
}

const listKey = (state, q) => `${state.ask.id}.${q}`;

function sized(el, card, q, part) {
  const key = listKey(card.state, q);
  return el.on_size_change((size, cx) =>
    card.handlers.list?.({ key, part, height: size.height }, cx)
  );
}

function hiddenCounts(state, q, parts) {
  const list = state.list?.key === listKey(state, q) ? state.list : null;
  if (list?.heights.view === undefined) return { below: 0, atStart: 0 };
  const { heights, top = 0, scale = 1 } = list;
  const gap = TIGHT * scale;
  let bottom = -gap;
  const ends = [];
  for (const { part, option } of parts) {
    bottom += (heights[part] ?? 0) + gap;
    if (option) ends.push(bottom);
  }
  const past = (limit) => ends.filter((end) => end > limit + FIT_PX).length;
  return { below: past(heights.view + top), atStart: past(heights.view) };
}

function questionParts(question, q, card) {
  const { state, paint, rows } = card;
  const own = rows.filter((row) => row.zone === "body" && row.q === q);
  const preview = previewOf(question, q, card);
  const head = h_flex()
    .items_center()
    .gap(GAP)
    .when(!isPaged(state.ask), (el) =>
      el.child(chip(question.header ?? `Question ${q + 1}`, paint))
    )
    .when(question.multiSelect === true, (el) => el.child(metaLine("Choose any", paint)));
  const measured = [
    { part: "head", el: head.id(`ask-${state.ask.id}-head`) },
    {
      part: "asked",
      el: body(question.question, TYPE.body.text, paint)
        .id(`ask-${state.ask.id}-asked`)
        .font_semibold(),
    },
    ...own.map((row) => ({
      part: row.key,
      option: true,
      el: ROW_VIEWS[row.kind](row, question, card),
    })),
  ];
  const items = [
    ...measured.map(({ part, el }) => sized(el, card, q, part)),
    ...(preview
      ? [well(monoLines(preview, paint), paint, COMMAND_MAX, `ask-${state.ask.id}-preview-${q}`)]
      : []),
    ...(hasPreview(question) && state.ask.kind === "question" ? [notesField(state, q, paint)] : []),
  ];
  return { items, counts: hiddenCounts(state, q, measured) };
}

function tabsProps(q, { state, handlers, answered }) {
  return {
    headers: headersOf(state.ask),
    answered: answered(),
    page: q,
    press: (to, cx) => handlers.act({ type: "page", to }, cx),
  };
}

export function questionBlock(card) {
  const { state, paint } = card;
  const q = pageOf(state);
  const question = card.questions[q];
  if (question === undefined) return [];
  const tabs = isPaged(state.ask) ? pageTabs(tabsProps(q, card), paint) : [];
  const { items, counts } = questionParts(question, q, card);
  const more = counts.below > 0 ? `${counts.below} more` : " ";
  const list = sized(
    v_flex()
      .id(`ask-${state.ask.id}-questions`)
      .w_full()
      .min_h(ROW_H * 2)
      .max_h(SIZES.skin.wellMaxHeight)
      .overflow_y_scroll()
      .when(Boolean(state.scroll), (el) => el.track_scroll(state.scroll))
      .on_scroll_wheel((_event, cx) => card.handlers.scrolled?.(cx))
      .gap(TIGHT)
      .children(items),
    card,
    q,
    "view"
  );
  return [
    ...tabs,
    list,
    ...(counts.atStart > 0
      ? [metaLine(more, paint).id(`ask-${state.ask.id}-more`).role("status").flex_none()]
      : []),
  ];
}
