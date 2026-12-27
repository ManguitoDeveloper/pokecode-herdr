import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { glyph } from "../../../shared/ui/bands.js";
import { MESSAGES } from "../utils/copy.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { textOf } from "../../../shared/ui/text.js";
import { BOX_GLYPH, clearLink, cover, foldHeader, press } from "./kit.js";
import {
  categoryColumns,
  chunk,
  countText,
  filterGroups,
  generationColumns,
  groupTicks,
  isOpen,
  rowOpen,
} from "./page/page.model.js";

const GENERATION_HEIGHT = 58;

const edge = (ctx, on) => (on ? ctx.t.selectedRing : ctx.t.ring);
const fill = (ctx, on) => (on ? ctx.t.selected : ctx.t.raise2);

function stateMark(ctx, row, size) {
  return glyph(BOX_GLYPH[row.state], [size, size], row.state === "empty" ? ctx.t.t3 : ctx.t.blue);
}

function toggleKind(ctx, kind, key) {
  return (cx) => ctx.handlers.toggle?.(kind, key, cx);
}

function generationKey(ctx, state, row) {
  const { fonts, t } = ctx;
  const thumb = row.kids.length > 0 ? state.thumbOf?.(row.kids[0].cover) : null;
  const on = row.state !== "empty";
  const body = v_flex()
    .relative()
    .flex_1()
    .min_w_0()
    .h(GENERATION_HEIGHT)
    .items_center()
    .justify_center()
    .gap(2)
    .rounded(SIZES.radius.row)
    .border(1)
    .border_color(edge(ctx, on))
    .bg(fill(ctx, on));
  return press(ctx, body, {
    id: `radio-generation-${row.key}`,
    label: MESSAGES.ticked(row.label, row.state),
    hover: t.hover,
    activate: toggleKind(ctx, row.kind, row.key),
  })
    .child(cover(ctx, thumb ?? null, 22, SIZES.radius.hint))
    .child(textOf(fonts, "pixel", TYPE.pixel.menu, on ? t.blue : t.t1, row.label.toUpperCase()))
    .child(textOf(fonts, "mono", 10, t.t3, countText(row)))
    .child(
      div()
        .absolute()
        .top(4)
        .right(4)
        .child(stateMark(ctx, row, 11))
    );
}

function kidChip(ctx, state, group, kid) {
  const { fonts, t } = ctx;
  const on = kid.state !== "empty";
  const body = h_flex()
    .flex_none()
    .h(28)
    .px(SIZES.space[1] * 2)
    .gap(6)
    .items_center()
    .rounded(SIZES.radius.control)
    .border(1)
    .border_color(edge(ctx, on))
    .bg(fill(ctx, on));
  return press(ctx, body, {
    id: `radio-${group.id}-${kid.key}`,
    label: MESSAGES.ticked(kid.label, kid.state),
    hover: t.hover,
    activate: toggleKind(ctx, kid.kind, kid.key),
  })
    .child(stateMark(ctx, kid, 11))
    .when(group.id === "generation", (el) =>
      el.child(cover(ctx, state.thumbOf?.(kid.cover) ?? null, 16, SIZES.radius.hint))
    )
    .child(textOf(fonts, "body", 12, t.t1, kid.label))
    .child(textOf(fonts, "mono", 10, t.t3, countText(kid)));
}

function tray(ctx, state, group, kids) {
  return ctx.nav.line(() =>
    h_flex()
      .id(`radio-${group.id}-tray`)
      .flex_wrap()
      .gap(SIZES.space[1] * 1.5)
      .p(SIZES.space[1] * 1.5)
      .rounded(SIZES.radius.row)
      .bg(ctx.t.well)
      .children(kids.map((kid) => kidChip(ctx, state, group, kid)))
  );
}

function openKids(state, group, rows) {
  return rows
    .filter((row) => row.kids.length > 0 && rowOpen(state, group, row))
    .flatMap((row) => row.kids);
}

function padded(cells, columns) {
  const out = [...cells];
  while (out.length < columns) out.push(div().flex_1());
  return out;
}

function generationLines(ctx, state, group) {
  const columns = generationColumns(state.width);
  const lines = chunk(group.rows, columns).map((line) =>
    ctx.nav.line(() =>
      h_flex()
        .gap(SIZES.space[1] * 2)
        .children(
          padded(
            line.map((row) => generationKey(ctx, state, row)),
            columns
          )
        )
    )
  );
  const kids = openKids(state, group, group.rows);
  if (kids.length > 0) lines.push(tray(ctx, state, group, kids));
  return lines;
}

function categoryKey(ctx, state, group, row) {
  const { fonts, handlers, t } = ctx;
  const on = row.state !== "empty";
  const open = rowOpen(state, group, row);
  const main = press(
    ctx,
    h_flex()
      .flex_1()
      .min_w_0()
      .h(30)
      .pl(SIZES.space[1] * 2)
      .pr(SIZES.space[1])
      .gap(6)
      .items_center(),
    {
      id: `radio-${group.id}-${row.key}`,
      label: MESSAGES.ticked(row.label, row.state),
      hover: t.hover,
      activate: toggleKind(ctx, row.kind, row.key),
    }
  )
    .child(stateMark(ctx, row, 11))
    .child(
      textOf(fonts, "pixel", TYPE.pixel.menu, on ? t.blue : t.t1, row.label)
        .flex_1()
        .min_w_0()
        .truncate()
    )
    .child(textOf(fonts, "mono", 10, t.t3, countText(row)));
  const fold = press(ctx, h_flex().flex_none().w(22).h(30).items_center().justify_center(), {
    id: `radio-${group.id}-${row.key}-fold`,
    label: MESSAGES.folded(row.label, open),
    hover: t.hover,
    activate: (cx) => handlers.panel?.(`${group.id}:${row.key}`, !open, cx),
  }).child(glyph(open ? "cursor-up" : "cursor-down", [12, 8], t.t3));
  return h_flex()
    .flex_1()
    .min_w_0()
    .rounded(SIZES.radius.control)
    .border(1)
    .border_color(edge(ctx, on))
    .bg(fill(ctx, on))
    .child(main)
    .when(row.kids.length > 0, (el) => el.child(fold));
}

function categoryLines(ctx, state, group) {
  const columns = categoryColumns(state.width);
  return chunk(group.rows, columns).flatMap((line) => {
    const out = [
      ctx.nav.line(() =>
        h_flex()
          .gap(SIZES.space[1] * 1.5)
          .children(
            padded(
              line.map((row) => categoryKey(ctx, state, group, row)),
              columns
            )
          )
      ),
    ];
    const kids = openKids(state, group, line);
    if (kids.length > 0) out.push(tray(ctx, state, group, kids));
    return out;
  });
}

function sectionLines(ctx, state, group, first) {
  const open = isOpen(state, `${group.id}-fold`, true);
  const count = groupTicks(group);
  const header = ctx.nav.line(() =>
    foldHeader(ctx, {
      id: `radio-${group.id}-fold`,
      label: group.label,
      open,
      count,
      trailing: count > 0 ? () => clearLink(ctx, group) : null,
      activate: (cx) => ctx.handlers.panel?.(`${group.id}-fold`, !open, cx),
    }).when(!first, (el) => el.mt(SIZES.space[1]))
  );
  if (!open) return [header];
  const body = group.id === "generation" ? generationLines : categoryLines;
  return [header, ...body(ctx, state, group)];
}

export function filterLines(ctx, state) {
  return filterGroups(state).flatMap((group, index) =>
    sectionLines(ctx, state, group, index === 0)
  );
}
