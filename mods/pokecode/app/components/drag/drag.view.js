import { View, div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { inFont, paintOf } from "../../../shared/ui/bands.js";
import iconMap from "../../../features/bench/iconmap.js";
import { iconPath, pickIcon } from "../../../features/bench/iconpick.js";
import { ghostOf } from "../../../features/bench/refs.js";
import { SIZES, TYPE, glassFill, withAlpha } from "../../../shared/theme/tokens.js";
import { insetsOf, stylePanel } from "../../../shared/ui/style-kit.js";
import { PHASE, ZONE } from "./drag.model.js";

export const GHOST_OFFSET = 14;
export const GHOST_WIDTH = 220;
export const DROP_LABEL = "Drop to add to the draft";

const GHOST_HEIGHT = 30;
const GHOST_ICON = 16;
const ICON_KINDS = new Set(["file", "folder", "image"]);
const GHOST_PAD = 10;
const LABEL_HEIGHT = 28;
const FILL_IDLE = 0.05;
const FILL_HOT = 0.14;
const RING_IDLE = 0.45;

export function ghostPlace(local, size) {
  const width = size?.width ?? Infinity;
  const height = size?.height ?? Infinity;
  const left = Math.max(0, Math.min(local.x + GHOST_OFFSET, width - GHOST_WIDTH));
  const top = Math.max(0, Math.min(local.y + GHOST_OFFSET, height - GHOST_HEIGHT));
  return { left, top };
}

function ring(paint, rect, radius, hot) {
  const color = hot ? paint.t.blue : withAlpha(paint.t.blue, RING_IDLE);
  const fill = withAlpha(paint.t.blue, hot ? FILL_HOT : FILL_IDLE);
  return div()
    .absolute()
    .left(rect.left)
    .top(rect.top)
    .w(rect.width)
    .h(rect.height)
    .rounded(radius)
    .border(2)
    .border_color(color)
    .bg(fill);
}

function ghostIcon({ kind, path, label }) {
  if (!ICON_KINDS.has(kind)) return null;
  const shape = kind === "folder" ? "folder" : "file";
  return image(iconPath(pickIcon(path ?? label, shape, false, iconMap), iconMap))
    .flex_none()
    .w(GHOST_ICON)
    .h(GHOST_ICON);
}

function ghost(paint, drag, size) {
  const shown = ghostOf(drag.refs);
  const { label, count } = shown;
  const icon = ghostIcon(shown);
  const place = ghostPlace(drag.local, size);
  const room = insetsOf(paint.style, paint.frame);
  const base = h_flex()
    .id("drag-ghost")
    .absolute()
    .left(place.left)
    .top(place.top)
    .max_w(GHOST_WIDTH)
    .h(GHOST_HEIGHT)
    .gap(8)
    .items_center()
    .shadow_lg();
  return stylePanel(base, paint, {
    token: "glassPill",
    radius: SIZES.radius.control,
    width: GHOST_WIDTH,
    height: GHOST_HEIGHT,
  })
    .pl(room.left + GHOST_PAD)
    .pr(room.right + GHOST_PAD)
    .when(icon !== null, (el) => el.child(icon))
    .child(
      inFont(div(), paint.fonts.body)
        .text_size(TYPE.body.meta)
        .text_color(paint.t.t1)
        .min_w(0)
        .truncate()
        .whitespace_nowrap()
        .child(label)
    )
    .when(count > 1, (el) =>
      el.child(
        inFont(div(), paint.fonts.mono)
          .flex_none()
          .px(6)
          .rounded(SIZES.radius.chip)
          .bg(paint.t.blue)
          .text_size(TYPE.mono.chip)
          .text_color(paint.t.t1)
          .child(`${count} items`)
      )
    );
}

function dropLabel(paint, rect) {
  const pill = h_flex()
    .h(LABEL_HEIGHT)
    .px(12)
    .items_center()
    .rounded(SIZES.radius.chip)
    .border(1)
    .border_color(paint.t.blue)
    .bg(glassFill(paint.t.glassPill, paint.style))
    .child(
      inFont(div(), paint.fonts.body)
        .text_size(TYPE.body.meta)
        .text_color(paint.t.blue)
        .child(DROP_LABEL)
    );
  return h_flex()
    .absolute()
    .left(rect.left)
    .top(rect.top)
    .w(rect.width)
    .h(rect.height)
    .items_center()
    .justify_center()
    .child(pill);
}

export default class DragLayer extends View {
  init(props, cx) {
    this.props = props;
    this.cx = cx;
  }

  update(props) {
    this.props = props;
  }

  render() {
    const { drag, targets, look, size } = this.props;
    const paint = paintOf(look);
    const root = div().id("drag-layer").absolute().inset_0();
    if (!paint || drag.phase !== PHASE.active || drag.local === null) return root;
    const hot = drag.zone !== null;
    return root
      .when(targets.chat !== null, (el) =>
        el.child(ring(paint, targets.chat, SIZES.radius.drawer, hot))
      )
      .when(targets.composer !== null, (el) =>
        el.child(ring(paint, targets.composer, SIZES.radius.input, drag.zone === ZONE.composer))
      )
      .when(hot && targets.composer !== null, (el) => el.child(dropLabel(paint, targets.composer)))
      .child(ghost(paint, drag, size));
  }
}
