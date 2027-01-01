import { div } from "gpui-kit";
import { Input, InputState } from "gpui-base";
import { inFont } from "../../../shared/ui/bands.js";
import {
  REFUSED_NOTICE,
  clipName,
  createDoubleClick,
  parseName,
} from "../../../shared/lib/sessions/chat-names.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { trackText } from "../../../shared/ui/text-focus.js";

const FOCUS_DELAY_MS = 50;
const FIELD_HEIGHT = 22;
const FIELD_PAD = 6;

export function createChipRename({ cx, onSave, now = Date.now }) {
  const input = InputState.new({});
  const taps = createDoubleClick({ now });
  let edit = null;

  const refused = () => parseName(input.value()).kind === "refused";

  function begin(chip) {
    edit = { key: chip.key, chip, refused: false };
    input.set_value(chip.title);
    cx.timer.after(FOCUS_DELAY_MS, () => {
      if (edit?.key !== chip.key) return;
      input.focus();
      input.set_selected_range({ start: 0, end: input.value().length });
    });
    cx.notify();
  }

  function leave() {
    if (edit === null) return;
    const { chip } = edit;
    const parsed = parseName(input.value());
    edit = null;
    taps.reset();
    cx.notify();
    if (parsed.kind === "refused" || parsed.name === chip.title) return;
    onSave(chip, parsed);
  }

  function submit() {
    if (edit === null) return;
    if (refused()) {
      edit = { ...edit, refused: true };
      cx.notify();
      return;
    }
    leave();
  }

  function cancel() {
    if (edit === null) return;
    edit = null;
    taps.reset();
    cx.notify();
  }

  input.on("submit", () => submit());
  trackText(input, {
    shown: () => edit !== null,
    changed: (focused) => {
      if (!focused) leave();
    },
  });
  input.on("change", () => {
    if (edit === null) return;
    const value = input.value();
    const clipped = clipName(value);
    if (clipped !== value) input.set_value(clipped);
    const flagged = refused();
    if (flagged === edit.refused) return;
    edit = { ...edit, refused: flagged };
    cx.notify();
  });

  function press(chip) {
    if (edit !== null && edit.key === chip.key) return true;
    if (edit !== null) leave();
    if (chip.renamable !== true) return false;
    if (!taps.tap(chip.key)) return false;
    begin(chip);
    return true;
  }

  function start(chip) {
    if (edit !== null) leave();
    begin(chip);
  }

  function sync(chips) {
    if (edit === null || chips.some((chip) => chip.key === edit.key)) return;
    edit = null;
    taps.reset();
  }

  function field(paint) {
    const { t } = paint;
    const ring = edit.refused ? t.red : t.blue;
    return inFont(div(), paint.fonts.body)
      .id(`chat-chip-edit-${edit.key}`)
      .flex_1()
      .min_w_0()
      .h(FIELD_HEIGHT)
      .px(FIELD_PAD)
      .rounded(SIZES.radius.chip)
      .bg(t.input)
      .border(1)
      .border_color(ring)
      .when(edit.refused, (el) => el.tooltip(REFUSED_NOTICE))
      .on_key_down((event, keys) => {
        if ((event.keystroke ?? event.key) !== "escape") return;
        keys.stop_propagation();
        cancel();
      })
      .on_mouse_down_out(() => leave())
      .child(Input.new(input).size_full().text_size(TYPE.body.name).text_color(t.t1));
  }

  return {
    press,
    start,
    sync,
    field,
    cancel,
    key: () => edit?.key ?? null,
    isEditing: () => edit !== null,
  };
}
