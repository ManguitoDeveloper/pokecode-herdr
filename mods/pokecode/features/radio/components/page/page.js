import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { glyph, paintOf } from "../../../../shared/ui/bands.js";
import { BANNERS, CARDS, MESSAGES } from "../../utils/copy.js";
import { playerCard, playerNotes } from "../card.js";
import { filterLines } from "../filters.js";
import { hint, refreshLink } from "../kit.js";
import { createNav, keyStep } from "../../controllers/keys.js";
import { RADIO_TITLE_MAX } from "../../../../shared/constants/radio-title.constants.js";
import { SIZES, TYPE } from "../../../../shared/theme/tokens.js";
import { textOf } from "../../../../shared/ui/text.js";
import { bannerKeys, cardKey, footerParts } from "./page.model.js";

const PAGE_PAD = 12;
const SECTION_GAP = 12;
const CARD_TEXT_WIDTH = 360;

function paintFor(state) {
  const look = state.fonts === undefined ? state.look : { ...state.look, fonts: state.fonts };
  const paint = paintOf(look);
  if (paint === null) return null;
  return { ...paint, look };
}

function banners(ctx, view) {
  const keys = bannerKeys(view);
  if (keys.length === 0) return null;
  return v_flex()
    .id("radio-banners")
    .gap(2)
    .children(keys.map((key) => hint(ctx, BANNERS[key], ctx.t.amber)));
}

function stateCard(ctx, key, state) {
  const { fonts, t } = ctx;
  const card = CARDS[key];
  return v_flex()
    .id("radio-state")
    .flex_1()
    .min_h_0()
    .items_center()
    .justify_center()
    .gap(SIZES.space[1])
    .p(SIZES.space[3])
    .child(textOf(fonts, "pixel", TYPE.pixel.label, t.t1, card.title).text_center())
    .child(
      textOf(fonts, "body", TYPE.body.name, t.t2, card.text(state.folder ?? ""))
        .max_w(CARD_TEXT_WIDTH)
        .text_center()
    )
    .child(refreshLink(ctx, state.radio.library.scanning === true));
}

function footerLine(ctx, library) {
  const { footer } = MESSAGES;
  const { songs, unsorted } = footerParts(library);
  const parts = [footer.songs(songs)];
  if (unsorted > 0) parts.push(footer.unsorted(unsorted));
  ctx.nav.row();
  return h_flex()
    .id("radio-footer")
    .items_center()
    .gap(SIZES.space[1])
    .child(
      h_flex()
        .flex_1()
        .min_w_0()
        .child(hint(ctx, parts.join(" · ")))
    )
    .child(refreshLink(ctx, library.scanning === true));
}

function onKey(nav, state, handlers) {
  return (event, cx) => {
    const step = keyStep(nav.rows, state.ui?.cursor ?? null, event.keystroke);
    if (step === null) return;
    cx.stop_propagation();
    handlers.cursor?.(step.cursor, cx);
    const line = nav.lineOf.get(step.cursor);
    if (line !== undefined) state.scroll?.scroll_to_item(line);
    if (step.activate) nav.actions.get(step.cursor)?.(cx);
  };
}

function takeFocus(focus, handlers, cx) {
  if (focus.is_focused()) return;
  focus.focus();
  handlers.focused?.(cx);
}

export function renderRadioPage(state, handlers) {
  const paint = paintFor(state);
  if (paint === null) return div();
  const { radio, focus = null } = state;
  const nav = createNav({
    cursor: state.ui?.cursor ?? null,
    focused: focus?.is_focused() === true,
  });
  const ctx = { ...paint, handlers, nav };
  const page = v_flex().id("radio-page").flex_1().min_w_0().min_h_0().p(PAGE_PAD).gap(SECTION_GAP);
  const key = cardKey(state, radio);
  if (key !== null)
    return page.children(
      [banners(ctx, radio), stateCard(ctx, key, state)].filter((part) => part !== null)
    );
  const pinned = [banners(ctx, radio), playerCard(ctx, state), playerNotes(ctx, radio)];
  const scroll = v_flex()
    .id("radio-scroll")
    .min_h_0()
    .flex_shrink_1()
    .overflow_y_scrollbar()
    .gap(SIZES.space[1] * 1.5)
    .p(SIZES.space[2])
    .rounded(SIZES.radius.drawer)
    .bg(ctx.t.raise)
    .border(1)
    .border_color(ctx.t.ring)
    .when(Boolean(state.scroll), (el) => el.track_scroll(state.scroll))
    .children(filterLines(ctx, state));
  return page
    .when(focus !== null, (el) =>
      el.track_focus(focus).on_mouse_down("left", (_event, cx) => takeFocus(focus, handlers, cx))
    )
    .on_key_down(onKey(nav, state, handlers))
    .children(pinned.filter((part) => part !== null))
    .child(scroll)
    .child(footerLine(ctx, radio.library));
}

export function radioPillParts({ fonts, t }, text) {
  return [
    glyph(text.paused ? "pause" : "note", text.paused ? [10, 10] : [9, 11], t.blue),
    textOf(fonts, "body", TYPE.body.meta, t.t1, text.title)
      .max_w(RADIO_TITLE_MAX)
      .truncate()
      .whitespace_nowrap(),
    textOf(fonts, "pixel", TYPE.pixel.hud, t.t3, text.label).flex_none().whitespace_nowrap(),
  ];
}
