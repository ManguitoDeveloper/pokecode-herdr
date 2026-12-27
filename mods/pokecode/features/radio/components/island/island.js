import { h_flex, v_flex } from "gpui-base";
import { glassSurface } from "../../../../shared/ui/glass.js";
import { MESSAGES } from "../../utils/copy.js";
import { elapsed, shuffleKey, transportKeys, volume } from "../card.js";
import { cover, press } from "../kit.js";
import { createNav } from "../../controllers/keys.js";
import { metaLine } from "../page/page.model.js";
import { isGame, skinnedTokens } from "../../../../shared/ui/style-kit.js";
import { SIZES, TYPE } from "../../../../shared/theme/tokens.js";
import { textOf } from "../../../../shared/ui/text.js";
import { islandAnchor, islandMotion, islandRects, islandSkin, skinRoom } from "./island.model.js";

export const ISLAND_ID = "pokecode-radio-island";

function nowRow(ctx, state) {
  const { fonts, handlers, t } = ctx;
  const { radio, map } = state;
  const lines = v_flex()
    .flex_1()
    .min_w_0()
    .gap(SIZES.island.lines)
    .child(
      textOf(fonts, "body", TYPE.body.name, t.t1, radio.song.display).font_weight(600).truncate()
    )
    .child(textOf(fonts, "body", TYPE.body.meta, t.t2, metaLine(radio, map)).truncate())
    .when((radio.next ?? null) !== null, (el) =>
      el.child(
        textOf(fonts, "body", TYPE.body.meta, t.t3, MESSAGES.upNext(radio.next.display)).truncate()
      )
    );
  const row = h_flex().w_full().items_center().gap(SIZES.space[2]).rounded(SIZES.radius.row);
  return press(ctx, row, {
    id: "radio-island-open",
    label: `${MESSAGES.openRadio}: ${radio.song.display}`,
    hover: t.hover,
    activate: (cx) => handlers.onRadio?.(cx),
  })
    .child(cover(ctx, radio.thumb, SIZES.island.cover, SIZES.radius.card))
    .child(lines);
}

function controls(ctx, radio) {
  const { island } = SIZES;
  return h_flex()
    .items_center()
    .justify_between()
    .child(shuffleKey(ctx, radio, { iconOnly: true, height: island.shuffle, iconSize: 18 }))
    .child(transportKeys(ctx, radio, { side: island.side, main: island.main }))
    .child(volume(ctx, radio));
}

function content(ctx, state, size, motion, anchor) {
  const { pad, gap } = SIZES.island;
  const body = v_flex().id("radio-island-body").absolute().top(0);
  return (anchor === "right" ? body.right(0) : body.left(0))
    .w(size.width)
    .h(size.height)
    .p(pad)
    .gap(gap)
    .opacity(motion.expanded ? 1 : 0)
    .transition("opacity", motion.content)
    .child(nowRow(ctx, state))
    .child(elapsed(ctx, state.status ?? null))
    .child(controls(ctx, state.radio));
}

export function renderRadioIsland(state, handlers) {
  const { fonts } = state;
  const skin = islandSkin(state);
  const t = skinnedTokens(state.t, skin);
  const { style, frame, family } = skin;
  const rects = islandRects(state.pill, state.free, skinRoom(skin));
  const motion = islandMotion({
    phase: state.phase,
    reduced: state.reduceMotion === true,
    game: isGame(style),
    reopened: state.reopened === true,
  });
  const rect = motion.grows && !motion.expanded ? rects.collapsed : rects.expanded;
  const ctx = { fonts, t, handlers, nav: createNav() };
  const resize = [
    ["left", motion.resize],
    ["width", motion.resize],
    ["height", motion.resize],
  ];
  return glassSurface({
    id: ISLAND_ID,
    rect,
    token: "glassPill",
    t,
    style,
    frame,
    family,
    radius: SIZES.radius.drawer,
    transitions: motion.grows ? resize : [],
    content: content(ctx, state, rects.inner, motion, islandAnchor(rects)),
  })
    .opacity(motion.expanded ? 1 : 0)
    .transition("opacity", motion.fade)
    .accessibility_label(MESSAGES.nowPlaying)
    .on_hover((hovered, cx) => handlers.onHover?.(hovered, cx));
}
