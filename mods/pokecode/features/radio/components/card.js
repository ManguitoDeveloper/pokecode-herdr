import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { glyph } from "../../../shared/ui/bands.js";
import { expTrack } from "../../../shared/ui/hp-bar/hp-bar.js";
import { MESSAGES } from "../utils/copy.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { textOf } from "../../../shared/ui/text.js";
import { cover, hint, icon, press, stepper, volumeSegments } from "./kit.js";
import { clockText, elapsedRatio, metaLine } from "./page/page.model.js";

const COVER = 128;
const CLOCK_WIDTH = 34;
const ROUND = { side: 40, main: 56 };
const KEY_HEIGHT = { small: 36, wide: 38 };

function header(ctx, view) {
  const { fonts, t } = ctx;
  const live = view.state === "playing";
  const station = view.song === null ? MESSAGES.station : view.label.toUpperCase();
  const dot = div()
    .flex_none()
    .w(8)
    .h(8)
    .rounded(SIZES.radius.pill)
    .bg(live ? t.mint : t.t3);
  return h_flex()
    .id("radio-header")
    .items_center()
    .gap(SIZES.space[1])
    .child(icon("radio", 20))
    .child(textOf(fonts, "pixel", TYPE.pixel.card, t.blue, station).flex_1().min_w_0().truncate())
    .child(dot)
    .child(
      textOf(
        fonts,
        "pixel",
        TYPE.pixel.card,
        live ? t.mint : t.t3,
        live ? MESSAGES.onAir : MESSAGES.standby
      ).flex_none()
    );
}

function titleBlock(ctx, state) {
  const { fonts, t } = ctx;
  const { radio, map } = state;
  const lines = v_flex().min_w_0().gap(2);
  if (radio.song === null) {
    return lines
      .child(textOf(fonts, "body", 18, t.t1, MESSAGES.nothing).font_weight(600))
      .child(textOf(fonts, "body", TYPE.body.meta, t.t3, MESSAGES.nothingHint));
  }
  lines
    .child(textOf(fonts, "body", 18, t.t1, radio.song.display).font_weight(600).truncate())
    .child(textOf(fonts, "body", TYPE.body.meta, t.t2, metaLine(radio, map)).truncate());
  return lines.when((radio.next ?? null) !== null, (el) =>
    el.child(
      textOf(fonts, "body", TYPE.body.meta, t.t3, MESSAGES.upNext(radio.next.display)).truncate()
    )
  );
}

function nowRow(ctx, state) {
  const { radio } = state;
  const matches =
    radio.matching > 0 && radio.song !== null ? hint(ctx, MESSAGES.matches(radio.matching)) : div();
  return h_flex()
    .id("radio-now")
    .gap(SIZES.space[2])
    .items_start()
    .child(cover(ctx, radio.thumb, COVER, SIZES.radius.card))
    .child(
      v_flex()
        .flex_1()
        .min_w_0()
        .h(COVER)
        .justify_between()
        .child(titleBlock(ctx, state))
        .child(matches)
    );
}

export function elapsed(ctx, status) {
  const { fonts, t } = ctx;
  const position = clockText(status?.position ?? 0);
  const length = clockText(status?.duration ?? 0);
  return h_flex()
    .id("radio-elapsed")
    .items_center()
    .gap(SIZES.space[1])
    .accessibility_label(MESSAGES.elapsed(position, length))
    .child(textOf(fonts, "mono", TYPE.mono.line, t.t3, position).w(CLOCK_WIDTH).flex_none())
    .child(
      div()
        .flex_1()
        .child(expTrack({ ratio: elapsedRatio(status) }))
    )
    .child(
      textOf(fonts, "mono", TYPE.mono.line, t.t3, length).w(CLOCK_WIDTH).flex_none().text_right()
    );
}

function roundKey(
  ctx,
  { id, label, glyphName, glyphSize, size, primary = false, disabled = false, activate }
) {
  const { t } = ctx;
  const fill = primary ? t.blue : t.raise2;
  const body = h_flex()
    .flex_none()
    .w(size)
    .h(size)
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.pill)
    .bg(fill)
    .border(1)
    .border_color(primary ? t.blue : t.ring);
  return press(ctx, body, {
    id,
    label,
    disabled,
    hover: primary ? t.cyan : t.hover,
    activate,
  }).child(glyph(glyphName, glyphSize, primary ? t.onAccent : t.t1));
}

function toggleLabel({ label, on, disabled, toggle }) {
  if (disabled) return MESSAGES.unavailable(label);
  if (toggle) return MESSAGES.toggled(label, on);
  return label;
}

function toggleKey(
  ctx,
  {
    id,
    label,
    iconName,
    iconSize,
    height,
    on = false,
    disabled = false,
    wide = false,
    toggle = true,
    iconOnly = false,
    activate,
  }
) {
  const { fonts, t } = ctx;
  const base = h_flex()
    .h(height)
    .items_center()
    .rounded(SIZES.radius.row)
    .border(1)
    .border_color(on ? t.selectedRing : t.ring)
    .bg(on ? t.selected : t.raise2);
  const sized = iconOnly
    ? base.w(height).justify_center()
    : base.px(SIZES.space[1] * 2).gap(SIZES.space[1] * 2);
  const shaped = wide ? sized.flex_1().min_w_0() : sized.flex_none();
  const text = toggleLabel({ label, on, disabled, toggle });
  return press(ctx, shaped, { id, label: text, disabled, hover: t.hover, activate })
    .child(icon(iconName, iconSize))
    .when(!iconOnly, (el) =>
      el.child(
        textOf(fonts, "pixel", TYPE.pixel.menu, on ? t.blue : t.t1, label)
          .flex_1()
          .min_w_0()
          .truncate()
      )
    )
    .when(on && !iconOnly, (el) =>
      el.child(textOf(fonts, "pixel", TYPE.pixel.card, t.blue, MESSAGES.on).flex_none())
    );
}

export function volume(ctx, view) {
  const { handlers, t } = ctx;
  return h_flex()
    .id("radio-volume")
    .items_center()
    .gap(SIZES.space[1])
    .accessibility_label(MESSAGES.volume(Math.round(view.volume * 10)))
    .child(
      stepper(ctx, {
        id: "radio-volume-down",
        label: MESSAGES.volumeDown,
        glyphName: "minus",
        size: [8, 2],
        box: 24,
        activate: (cx) => handlers.stepVolume?.(-1, cx),
      })
    )
    .child(volumeSegments(ctx, view, { width: 4, height: 16, gap: 2, on: t.blue, off: t.raise2 }))
    .child(
      stepper(ctx, {
        id: "radio-volume-up",
        label: MESSAGES.volumeUp,
        glyphName: "plus",
        size: [8, 8],
        box: 24,
        activate: (cx) => handlers.stepVolume?.(1, cx),
      })
    );
}

export function shuffleKey(
  ctx,
  view,
  { iconOnly = false, height = KEY_HEIGHT.small, iconSize = 22 } = {}
) {
  const { handlers } = ctx;
  return toggleKey(ctx, {
    id: "radio-shuffle",
    label: MESSAGES.shuffle,
    iconName: "random",
    iconSize,
    height,
    on: view.shuffle,
    iconOnly,
    activate: (cx) => handlers.setShuffle?.(!view.shuffle, cx),
  });
}

export function transportKeys(ctx, view, { side = ROUND.side, main = ROUND.main } = {}) {
  const { handlers } = ctx;
  const playing = view.state === "playing";
  const idle = view.state === "stopped" && view.matching === 0;
  const act = (name) => (cx) => handlers[name]?.(cx);
  const prev = roundKey(ctx, {
    id: "radio-prev",
    label: MESSAGES.previous,
    glyphName: "prev",
    glyphSize: [11, 12],
    size: side,
    activate: act("prev"),
  });
  const play = roundKey(ctx, {
    id: "radio-play",
    label: playing ? MESSAGES.pause : MESSAGES.play,
    glyphName: playing ? "pause" : "play",
    glyphSize: [14, 14],
    size: main,
    primary: true,
    disabled: idle,
    activate: act("playPause"),
  });
  const next = roundKey(ctx, {
    id: "radio-next",
    label: MESSAGES.next,
    glyphName: "next",
    glyphSize: [11, 12],
    size: side,
    activate: act("next"),
  });
  return h_flex()
    .flex_none()
    .items_center()
    .gap(SIZES.space[2])
    .child(prev)
    .child(play)
    .child(next);
}

function transport(ctx, view) {
  const { nav } = ctx;
  nav.row();
  const shuffle = shuffleKey(ctx, view);
  const keys = transportKeys(ctx, view);
  return h_flex()
    .id("radio-transport")
    .items_center()
    .gap(SIZES.space[1])
    .child(h_flex().flex_1().min_w_0().child(shuffle))
    .child(keys)
    .child(h_flex().flex_1().min_w_0().justify_end().child(volume(ctx, view)));
}

function modes(ctx, view) {
  const { handlers, nav } = ctx;
  const following = view.mode === "follow";
  const blocked = !view.follow.available && !following;
  nav.row();
  return h_flex()
    .id("radio-modes")
    .gap(SIZES.space[1] * 2)
    .child(
      toggleKey(ctx, {
        id: "radio-play-all",
        label: MESSAGES.playAll,
        iconName: "radio",
        iconSize: 26,
        height: KEY_HEIGHT.wide,
        wide: true,
        toggle: false,
        activate: (cx) => handlers.playAll?.(cx),
      })
    )
    .child(
      toggleKey(ctx, {
        id: "radio-follow",
        label: MESSAGES.follow,
        iconName: "follow",
        iconSize: 26,
        height: KEY_HEIGHT.wide,
        wide: true,
        on: following,
        disabled: blocked,
        activate: (cx) => handlers.setMode?.(following ? "filter" : "follow", cx),
      })
    );
}

export function playerCard(ctx, state) {
  const { radio } = state;
  const { t } = ctx;
  return v_flex()
    .id("radio-player")
    .gap(SIZES.space[2])
    .p(SIZES.space[2])
    .rounded(SIZES.radius.card + SIZES.space[0] / 2)
    .bg(t.raise)
    .border(1)
    .border_color(t.ring)
    .child(header(ctx, radio))
    .child(nowRow(ctx, state))
    .child(elapsed(ctx, state.status ?? null))
    .child(transport(ctx, radio))
    .child(modes(ctx, radio));
}

export function playerNotes(ctx, view) {
  const { t } = ctx;
  const notes = [];
  if (view.matching === 0) notes.push(hint(ctx, MESSAGES.noMatch(view.label), t.amber));
  if (!view.follow.available && view.mode !== "follow") notes.push(hint(ctx, MESSAGES.followOff));
  if (notes.length === 0) return null;
  return v_flex().id("radio-notes").w_full().gap(2).children(notes);
}
