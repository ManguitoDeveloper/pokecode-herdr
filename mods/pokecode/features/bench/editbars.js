import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { typed } from "./chrome.js";
import { actionButton } from "./viewerkit.js";

const BAR_HEIGHT = 34;
const REPLACE_HINT = "Undo history resets after Replace all";

const LABEL_WIDTH = 52;
const WELL_HEIGHT = 24;

function inputWell(tokens, state, width) {
  return div()
    .w(width)
    .h(WELL_HEIGHT)
    .px(8)
    .rounded(6)
    .bg(tokens.input)
    .flex()
    .items_center()
    .flex_none()
    .child(Input.new(state).size_full().text_size(12).text_color(tokens.t1));
}

function barRow(tokens) {
  return h_flex()
    .h(BAR_HEIGHT)
    .w_full()
    .flex_none()
    .items_center()
    .gap(8)
    .px(12)
    .bg(tokens.raise)
    .border_b(1)
    .border_color(tokens.hairline);
}

export function gotoBar(tokens, fonts, { input, total }) {
  return barRow(tokens)
    .child(typed(div(), fonts.body, 12, tokens.t2).child("Go to line"))
    .child(inputWell(tokens, input, 140))
    .child(typed(div(), fonts.mono, 11.5, tokens.t3).child(`of ${total}`));
}

function findRow(tokens, fonts, bar) {
  return barRow(tokens)
    .child(typed(div(), fonts.body, 12, tokens.t2).w(LABEL_WIDTH).flex_none().child("Find"))
    .child(inputWell(tokens, bar.queryInput, 220))
    .child(typed(div(), fonts.mono, 11.5, tokens.t3).min_w(72).flex_none().child(bar.label))
    .children(bar.finds.map((action) => actionButton(tokens, fonts, action)));
}

function replaceRow(tokens, fonts, bar) {
  return barRow(tokens)
    .child(typed(div(), fonts.body, 12, tokens.t2).w(LABEL_WIDTH).flex_none().child("Replace"))
    .child(inputWell(tokens, bar.replaceInput, 220))
    .children(bar.replaces.map((action) => actionButton(tokens, fonts, action)))
    .child(
      typed(div(), fonts.body, 11, tokens.t3).flex_1().min_w(0).truncate().child(REPLACE_HINT)
    );
}

export function findBar(tokens, fonts, bar) {
  return v_flex()
    .id("find-bar")
    .w_full()
    .flex_none()
    .child(findRow(tokens, fonts, bar))
    .when(bar.replaces.length > 0, (el) => el.child(replaceRow(tokens, fonts, bar)));
}

export function conflictBar(tokens, fonts, { title, body, actions }) {
  return barRow(tokens)
    .id("conflict-bar")
    .child(typed(div(), fonts.pixel, 12, tokens.amber).flex_none().child(title))
    .child(typed(div(), fonts.body, 12, tokens.t2).flex_1().min_w(0).truncate().child(body))
    .children(actions.map((action) => actionButton(tokens, fonts, action)));
}
