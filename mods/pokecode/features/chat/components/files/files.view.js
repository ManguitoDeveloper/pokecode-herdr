import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import iconMap from "../../../bench/iconmap.js";
import { iconPath, pickIcon } from "../../../bench/iconpick.js";
import { leftTruncate } from "../../../../shared/utils/file-names.js";
import { inFont } from "../../../../shared/ui/bands.js";
import { coverImage, openable } from "../images/images.view.js";
import { MOTION, SIZES, TYPE } from "../../../../shared/theme/tokens.js";
import { pulsing } from "../../../../shared/ui/pulse.js";
import { FILE_CARD, cardsShown } from "./files.model.js";

const FILE_LABELS = Object.freeze({
  more: (count) => `+${count}`,
  missing: (path) => `Not found · ${path}`,
  unavailable: "Image unavailable",
});

const PULSE = { from: MOTION.pulseRange[0], to: MOTION.pulseRange[1], period: MOTION.pulseMs };
const PARENT_MAX = 28;
const MISSING_OPACITY = 0.5;
const CARD_PAD = 8;
const CARD_GAP = 8;
const CHIP_HEIGHT = 22;
const THUMB_BOX = Object.freeze({ width: FILE_CARD.thumb, height: FILE_CARD.thumb });

function voice(paint, name, size, color) {
  return inFont(div(), paint.fonts[name]).text_size(size).text_color(color);
}

function glyphOf(name, kind) {
  const icon = iconPath(pickIcon(name, kind, false, iconMap), iconMap);
  return image(icon).w(FILE_CARD.icon).h(FILE_CARD.icon).flex_none();
}

function thumbOf(tile, paint) {
  const box = div()
    .relative()
    .flex_none()
    .w(FILE_CARD.thumb)
    .h(FILE_CARD.thumb)
    .rounded(SIZES.radius.chip)
    .overflow_hidden()
    .bg(paint.t.raise2);
  if (tile.status !== "ready")
    return box.flex().items_center().justify_center().child(glyphOf(tile.name, "file"));
  return box.child(coverImage(tile, THUMB_BOX));
}

function shell(id, spec, tip) {
  const { style } = spec;
  return h_flex()
    .id(`file-card-${id}`)
    .flex_none()
    .w(Math.min(FILE_CARD.width, spec.width))
    .h(FILE_CARD.height)
    .px(CARD_PAD)
    .gap(CARD_GAP)
    .items_center()
    .rounded(style.radius)
    .bg(style.fill)
    .tooltip(tip);
}

function labels(name, parent, spec) {
  const { paint, style } = spec;
  return v_flex()
    .flex_1()
    .min_w_0()
    .child(
      voice(paint, "body", TYPE.body.meta, style.ink)
        .w_full()
        .truncate()
        .whitespace_nowrap()
        .child(name)
    )
    .when(parent !== "", (el) =>
      el.child(
        voice(paint, "mono", TYPE.mono.chip, style.muted)
          .w_full()
          .truncate()
          .whitespace_nowrap()
          .child(leftTruncate(parent, PARENT_MAX))
      )
    );
}

function pressable(el, id, press) {
  return openable(el, { id }, { focus: null, open: press });
}

function fileCardView(card, spec) {
  if (card.state === "missing") {
    return shell(card.id, spec, FILE_LABELS.missing(card.tip))
      .opacity(MISSING_OPACITY)
      .child(glyphOf(card.name, card.kind))
      .child(labels(card.name, card.parent, spec));
  }
  const body = shell(card.id, spec, card.tip)
    .child(glyphOf(card.name, card.kind))
    .child(labels(card.name, card.parent, spec));
  return pressable(body, card.id, () => spec.files.open(card));
}

function isFileTile(tile, spec) {
  return spec.files !== null && tile.kind === "file";
}

function tilePress(tile, spec) {
  if (isFileTile(tile, spec)) return () => spec.files.open({ path: tile.path, line: null });
  return (_id, cx) => spec.openTile(tile.id, cx);
}

function tileView(tile, spec) {
  const described = isFileTile(tile, spec)
    ? spec.files.describe(spec.item, tile.path)
    : { parent: "", tip: tile.name };
  const parent = tile.status === "unavailable" ? FILE_LABELS.unavailable : described.parent;
  const body = shell(tile.id, spec, described.tip)
    .child(thumbOf(tile, spec.paint))
    .child(labels(tile.name, parent, spec));
  if (tile.status === "pending") return pulsing(body, PULSE, { reduced: spec.paint.reduceMotion });
  if (tile.status === "unavailable") return body.opacity(MISSING_OPACITY);
  return pressable(body, tile.id, tilePress(tile, spec));
}

function moreChip(count, spec) {
  const { paint, style } = spec;
  return voice(paint, "body", TYPE.body.meta, style.ink)
    .id(`file-more-${spec.item.id}`)
    .flex_none()
    .h(CHIP_HEIGHT)
    .px(8)
    .flex()
    .items_center()
    .rounded(SIZES.radius.control)
    .bg(style.fill)
    .cursor_pointer()
    .hover((state) => state.opacity(0.88))
    .on_click((_event, cx) => {
      cx.stop_propagation();
      spec.toggle(cx);
    })
    .child(FILE_LABELS.more(count));
}

function fileEntries(spec) {
  const found = spec.found ?? null;
  const tiles = spec.tiles ?? [];
  const cards = found?.cards ?? [];
  const entries = [...tiles.map((tile) => ({ tile })), ...cards.map((card) => ({ card }))];
  return { entries, extra: found?.extra ?? 0 };
}

export function fileStrip(spec) {
  const { entries, extra } = fileEntries(spec);
  if (entries.length === 0) return null;
  const { shown, more } = cardsShown(entries, { open: spec.expanded === true, extra });
  return h_flex()
    .flex_none()
    .w_full()
    .flex_wrap()
    .gap(FILE_CARD.gap)
    .children(
      shown.map((entry) =>
        entry.tile ? tileView(entry.tile, spec) : fileCardView(entry.card, spec)
      )
    )
    .when(more > 0, (el) => el.child(moreChip(more, spec)));
}
