/** @import { Composer } from "../composer.js" */
import { slashCommands } from "../components/slash/slash.view.js";
import { completion, rowInsert, spliceToken } from "../utils/complete.js";
import { messageOf, rangeOf } from "../utils/edits.js";
import { refuse } from "./draft.js";
import { sourceOf } from "./popup-items.js";
import { activeTrigger, syncTrigger } from "./popup-link.js";
import { setText } from "./text.js";

const ITEMS_BY_KIND = { slash: slashCommands, file: (items) => items };

/** @param {Composer} composer */
function finish(composer, edit, cx) {
  composer.popup = null;
  composer.dismissed = null;
  setText(composer, edit.text, edit.caret, cx);
  composer.state.focus();
  cx.notify();
}

/** @param {Composer} composer */
export function completeRow(composer, row, cx) {
  const popup = composer.popup;
  if (popup === null || !row) return;
  const { insert, spaced } = rowInsert(popup.kind, row.source);
  finish(composer, spliceToken(composer.state.value(), popup.trigger, insert, spaced), cx);
}

/** @param {Composer} composer */
function unchanged(composer, text, trigger) {
  return composer.state.value() === text && rangeOf(composer.state)?.end === trigger.to;
}

/** @param {Composer} composer */
function apply(composer, { text, trigger, items }, cx) {
  const result = completion(trigger.kind, ITEMS_BY_KIND[trigger.kind](items), trigger.query);
  if (result === null) return;
  composer.dismissed = null;
  if (result.insert === null) {
    syncTrigger(composer, cx);
    cx.notify();
    return;
  }
  finish(composer, spliceToken(text, trigger, result.insert, result.spaced), cx);
}

/** @param {Composer} composer */
export function tabComplete(composer, cx) {
  const trigger = activeTrigger(composer);
  if (trigger === null) return;
  cx.stop_propagation();
  const text = composer.state.value();
  const { chat } = composer.props;
  cx.spawn(async (task) => {
    try {
      const items = await sourceOf(composer, trigger.kind);
      if (composer.props.chat === chat && unchanged(composer, text, trigger))
        apply(composer, { text, trigger, items }, task);
    } catch (error) {
      refuse(composer, chat, messageOf(error));
    }
    task.notify();
  });
}
