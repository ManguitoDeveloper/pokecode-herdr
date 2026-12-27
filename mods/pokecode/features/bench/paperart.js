import { image } from "gpui-kit";
import { v_flex } from "gpui-base";
import { paperPath } from "../../shared/assets/assets.js";
import { overlayBox, overlayMeets } from "../../shared/theme/paper/paper.js";

function piece(record, name, ctx, height) {
  return image(paperPath(record.id, name, ctx.g.scale))
    .flex_none()
    .w(ctx.g.width)
    .h(height);
}

function edgeArt(name) {
  return (row, ctx) => [piece(ctx.record, name, ctx, row.px).absolute().left(0).top(0)];
}

function bandArt(row, ctx) {
  const { g, record } = ctx;
  const phase = row.k0 % g.steps;
  const copies = Math.ceil((phase + row.pitches) / g.stripPitches);
  const strips = Array.from({ length: copies }, () =>
    piece(record, "strip", ctx, g.stripPitches * g.pitch)
  );
  return [
    v_flex()
      .absolute()
      .left(0)
      .top(-phase * g.pitch)
      .w(g.width)
      .children(strips),
  ];
}

const BASE_ART_BY_KIND = { paperTop: edgeArt("top"), paperBottom: edgeArt("bottom") };

function overlayArt(row, ctx) {
  const box = overlayBox(ctx.record, ctx.g.zoom);
  if (!overlayMeets(box, row.y, row.px)) return [];
  const { id } = ctx.record;
  return [
    image(paperPath(id, "overlay", ctx.g.scale))
      .absolute()
      .left(box.x)
      .top(box.y - row.y)
      .w(box.width)
      .h(box.height),
  ];
}

export function paperArt(row, ctx) {
  const base = (BASE_ART_BY_KIND[row.kind] ?? bandArt)(row, ctx);
  return [...base, ...overlayArt(row, ctx)];
}
