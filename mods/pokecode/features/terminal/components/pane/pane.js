import { View, div } from "gpui-kit";
import { Textarea, TextareaState, h_flex, v_flex } from "gpui-base";
import { checking } from "herdr";
import { hc } from "../../../../shared/lib/io/commands.js";
import { inFont, paintOf } from "../../../../shared/ui/bands.js";
import { enterSession } from "../../../composer/composer.js";
import { CARD_GAP, CARD_MARGIN } from "../../../../shared/ui/composer-box.js";
import {
  MAX_ROWS,
  enterBefore,
  historyStep,
  isNewlineGrowth,
  onEnter,
} from "../../../composer/composer.model.js";
import { timed } from "../../../../shared/lib/io/stats.js";
import { openLayoutLabel } from "../../../../shared/store/terminal-layout.js";
import { createShellRoute } from "../../controllers/shell.js";
import { createScreenWatch } from "../../controllers/watch.js";
import { SIZES, TYPE } from "../../../../shared/theme/tokens.js";
import {
  ROW_HEIGHT,
  columnsFor,
  historyFor,
  rowsFitting,
  screenRows,
  wheelLines,
  windowOf,
} from "./utils/screen.js";
import {
  PLACEHOLDER,
  PROMPT_GLYPH,
  SHELL_KEYS,
  keyById,
  lineAction,
  remember,
} from "./utils/line.js";

export const COPY = Object.freeze({
  reading: "Reading the terminal…",
  empty: "Nothing on the screen yet",
  unreadable: (reason) => `Cannot read the terminal: ${reason}`,
  latest: "↓ Latest",
  run: "Run",
});

const TOOLBAR_HEIGHT = 34;
const BUTTON = 28;
const KEY_HEIGHT = 24;
const WELL_PAD = { x: 10, y: 6 };
const DISABLED_OPACITY = 0.5;
const PILL_HEIGHT = 26;
const FOCUS_RING = "blue";
const EMPTY_LINE = " ";

const contentOf = (state) => state.content?.() ?? state.value();
const rangeOf = (state) => state.selected_range?.() ?? null;
const messageOf = (error) => String(error?.message ?? error);

function freshTrack(state) {
  return { prev: "", value: state.value(), prevContent: null, content: contentOf(state) };
}

function textButton(paint, { id, label, press, tip = null }) {
  const { t } = paint;
  return inFont(div(), paint.fonts.body)
    .id(id)
    .flex_none()
    .px(8)
    .h(24)
    .flex()
    .items_center()
    .rounded(SIZES.radius.control)
    .text_size(TYPE.body.meta)
    .text_color(t.t2)
    .whitespace_nowrap()
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.t1))
    .when(tip !== null, (el) => el.tooltip(tip))
    .on_click((_event, cx) => press(cx))
    .child(label);
}

export class TermPane extends View {
  init(props, cx) {
    this.cx = cx;
    this.props = props ?? {};
    this.route = createShellRoute({
      hc,
      readOnly: this.props.readOnly === true,
      available: true,
      isShell: (address) => this.props.isShell?.(address) === true,
    });
    this.watch = createScreenWatch({
      cx,
      read: (address, lines) => this.route.read(address, lines),
    });
    this.size = null;
    this.offset = 0;
    this.carry = 0;
    this.memo = { text: null, columns: 0, rows: [] };
    this.address = null;
    this.drafts = new Map();
    this.histories = new Map();
    this.history = { index: -1, stash: null };
    this.recalled = null;
    this.error = null;
    this.focused = false;
    this.shiftHeld = false;
    this.inboxSeq = this.props.inbox?.seq ?? 0;
    this.state = TextareaState.new({ rows: 1 });
    this.state.set_auto_grow(1, MAX_ROWS);
    this.track = freshTrack(this.state);
    if (checking()) return;
    this.state.on("change", (_event, task) => this.onChange(task));
    this.state.on("submit", (event, task) => this.onSubmit(event, task));
    this.state.on("focus", (_event, task) => this.setFocused(true, task));
    this.state.on("blur", (_event, task) => this.setFocused(false, task));
    this.probe(cx);
    this.sync();
  }

  update(props) {
    this.props = props ?? {};
    this.route.setReadOnly(this.props.readOnly === true);
    this.takeInbox(this.props.inbox);
    this.sync();
  }

  release() {
    this.watch.stop();
  }

  probe(cx) {
    cx.spawn(async (task) => {
      const ready = await hc(["-V"])
        .then((result) => result.code === 0)
        .catch(() => false);
      this.route.setAvailable(ready);
      this.sync();
      task.notify();
    });
  }

  takeInbox(inbox) {
    if (!inbox || !(inbox.seq > this.inboxSeq)) return;
    this.inboxSeq = inbox.seq;
    if (inbox.action === "focus") this.state.focus();
    if (inbox.action === "insert" && this.state.value() === "")
      this.state.set_value(String(inbox.text ?? ""));
  }

  sync() {
    const { shell = null, active = false } = this.props;
    const address = shell?.address ?? null;
    if (address !== this.address) this.switchTo(address);
    if (!active || address === null) {
      this.watch.stop();
      return;
    }
    this.watch.start({
      address,
      lines: historyFor({ agent: shell.agent === true, scrolled: this.offset > 0 }),
    });
  }

  switchTo(address) {
    if (this.address !== null) {
      const text = this.state.value();
      if (text === "") this.drafts.delete(this.address);
      if (text !== "") this.drafts.set(this.address, contentOf(this.state));
    }
    this.address = address;
    this.state.set_value(this.drafts.get(address) ?? "");
    this.history = { index: -1, stash: null };
    this.offset = 0;
    this.carry = 0;
    this.error = null;
    this.remember();
  }

  remember() {
    const value = this.state.value();
    if (value === this.track.value) return;
    this.track = {
      prev: this.track.value,
      value,
      prevContent: this.track.content,
      content: contentOf(this.state),
    };
  }

  setFocused(focused, cx) {
    this.focused = focused;
    this.shiftHeld = false;
    cx.notify();
  }

  onChange(cx) {
    this.remember();
    this.error = null;
    if (this.history.index !== -1 && this.state.value() !== this.recalled)
      this.history = { index: -1, stash: null };
    cx.notify();
  }

  reason() {
    return this.route.reason(this.address);
  }

  onKey(event, cx) {
    if (event.key === "enter") {
      this.wrapEnter(event, cx);
      return;
    }
    const action = lineAction(event, {
      text: this.state.value(),
      range: rangeOf(this.state),
      browsing: this.history.index !== -1,
    });
    if (action === null) return;
    cx.stop_propagation();
    if (action === "leave") this.props.onLeave?.(cx);
    if (action === "interrupt" || action === "end") this.press(action, cx);
    if (action === "older") this.recall("up", cx);
    if (action === "newer") this.recall("down", cx);
  }

  wrapEnter(event, cx) {
    cx.stop_propagation();
    if (event.modifiers?.shift === true) {
      this.insertNewline(cx);
      return;
    }
    if (enterSession.submitSeen) return;
    this.runEnter({ shift: false }, cx);
  }

  onSubmit(event, cx) {
    enterSession.submitSeen = true;
    this.runEnter({ shift: event.shift === true }, cx);
  }

  insertNewline(cx) {
    this.state.replace("\n");
    this.remember();
    cx.notify();
  }

  runEnter(event, cx) {
    const after = this.state.value();
    const before = enterBefore(this.track, after);
    const result = onEnter({ shift: event.shift || this.shiftHeld }, before.text, after);
    if (result.insertNewline) {
      this.insertNewline(cx);
      return;
    }
    if (!result.send) return;
    if (isNewlineGrowth(before.text, after)) this.restore(before);
    this.run(result.text, before.content ?? before.text, cx);
  }

  restore(before) {
    this.state.set_value(before.content ?? before.text);
    this.remember();
  }

  clickRun(cx) {
    const text = this.state.value();
    this.run(text, contentOf(this.state), cx);
  }

  run(text, content, cx) {
    if (text.trim() === "") return;
    const address = this.address;
    const reason = this.reason();
    if (reason !== null) {
      this.error = reason;
      cx.notify();
      return;
    }
    this.histories.set(address, remember(this.histories.get(address) ?? [], text));
    this.history = { index: -1, stash: null };
    this.state.set_value("");
    this.remember();
    this.offset = 0;
    this.deliver(
      () => this.route.send(address, text),
      cx,
      () => {
        if (this.address === address && this.state.value() === "") this.state.set_value(content);
      }
    );
  }

  press(id, cx) {
    const entry = keyById(id);
    const address = this.address;
    const reason = this.reason();
    if (entry === null) return;
    if (reason !== null) {
      this.error = reason;
      cx.notify();
      return;
    }
    this.deliver(
      () => this.route.keys(address, entry.keys),
      cx,
      () => {}
    );
  }

  deliver(send, cx, undo) {
    cx.spawn(async (task) => {
      try {
        await send();
        this.watch.poke();
      } catch (error) {
        this.error = messageOf(error);
        undo();
      }
      task.notify();
    });
  }

  recall(dir, cx) {
    const list = this.histories.get(this.address) ?? [];
    const step = historyStep(this.history, dir, this.state.value(), list);
    if (step === null) return;
    this.history = { index: step.index, stash: step.stash };
    this.recalled = step.text;
    this.state.set_value(step.text);
    this.state.set_selected_range?.({ start: step.text.length, end: step.text.length });
    this.remember();
    cx.notify();
  }

  rowsOf(columns) {
    const text = this.watch.text();
    if (text === null) return [];
    if (this.memo.text === text && this.memo.columns === columns) return this.memo.rows;
    this.memo = { text, columns, rows: screenRows(text, columns) };
    return this.memo.rows;
  }

  onWheel(event, cx) {
    const step = wheelLines(event.delta?.y ?? 0, this.carry);
    this.carry = step.carry;
    if (step.lines === 0) return;
    const before = this.offset;
    this.offset = Math.max(0, this.offset + step.lines);
    if ((before === 0) !== (this.offset === 0)) this.sync();
    cx.notify();
  }

  latest(cx) {
    this.offset = 0;
    this.sync();
    cx.notify();
  }

  measured(size, cx) {
    const changed =
      this.size === null || size.width !== this.size.width || size.height !== this.size.height;
    this.size = size;
    if (changed) cx.notify();
  }

  toolbar(paint) {
    const { t } = paint;
    const { shell } = this.props;
    const handlers = this.props;
    return h_flex()
      .w_full()
      .flex_none()
      .h(TOOLBAR_HEIGHT)
      .px(CARD_MARGIN + 2)
      .gap(6)
      .items_center()
      .child(
        inFont(div(), paint.fonts.mono)
          .flex_none()
          .text_size(TYPE.mono.chip)
          .text_color(t.t2)
          .child(shell.program ?? "terminal")
      )
      .child(
        inFont(div(), paint.fonts.mono)
          .flex_1()
          .min_w_0()
          .truncate()
          .text_size(TYPE.mono.chip)
          .text_color(t.t3)
          .child(shell.cwd ?? "")
      )
      .child(
        textButton(paint, {
          id: "term-main",
          label: openLayoutLabel(),
          press: (cx) => handlers.onMain?.(cx),
        })
      );
  }

  screen(paint) {
    const { t } = paint;
    const size = this.size ?? { width: 0, height: 0 };
    const columns = columnsFor(size.width, TYPE.mono.line);
    const view = windowOf(this.rowsOf(columns), {
      height: rowsFitting(size.height),
      offset: this.offset,
    });
    const failure = this.watch.failure();
    const text = this.watch.text();
    const body = v_flex()
      .id("term-rows")
      .size_full()
      .overflow_hidden()
      .on_size_change((next, cx) => this.measured(next, cx));
    for (const row of view.rows)
      body.child(
        div()
          .flex_none()
          .h(ROW_HEIGHT)
          .whitespace_nowrap()
          .child(row === "" ? EMPTY_LINE : row)
      );
    const note = this.note(text, failure, view.rows.length);
    return v_flex()
      .id("term-screen")
      .flex_1()
      .min_h_0()
      .relative()
      .mx(CARD_MARGIN)
      .px(WELL_PAD.x)
      .py(WELL_PAD.y)
      .rounded(SIZES.radius.card)
      .bg(t.well)
      .border(1)
      .border_color(t.hairline)
      .overflow_hidden()
      .on_scroll_wheel((event, cx) => this.onWheel(event, cx))
      .text_size(TYPE.mono.line)
      .text_color(t.t1)
      .line_height(`${ROW_HEIGHT}px`)
      .child(inFont(body, paint.fonts.mono))
      .when(note !== null, (el) => el.child(this.noteView(paint, note, failure !== null)))
      .when(!view.atBottom, (el) => el.child(this.latestPill(paint)));
  }

  note(text, failure, shown) {
    if (failure !== null && shown === 0) return COPY.unreadable(failure);
    if (text === null) return COPY.reading;
    if (shown === 0) return COPY.empty;
    return null;
  }

  noteView(paint, note, failed) {
    const color = failed ? paint.t.red : paint.t.t3;
    return inFont(div(), paint.fonts.body)
      .absolute()
      .left(WELL_PAD.x)
      .top(WELL_PAD.y)
      .text_size(TYPE.body.meta)
      .text_color(color)
      .child(note);
  }

  latestPill(paint) {
    const { t } = paint;
    return div()
      .absolute()
      .bottom(8)
      .right(10)
      .child(
        inFont(div(), paint.fonts.body)
          .id("term-latest")
          .h(PILL_HEIGHT)
          .px(12)
          .flex()
          .items_center()
          .rounded(SIZES.radius.pill)
          .bg(t.blue)
          .text_size(TYPE.body.meta)
          .font_medium()
          .text_color(t.onAccent)
          .cursor_pointer()
          .on_click((_event, cx) => this.latest(cx))
          .child(COPY.latest)
      );
  }

  keyRow(paint, reason) {
    const { t } = paint;
    const chips = SHELL_KEYS.map((entry) =>
      inFont(div(), paint.fonts.mono)
        .id(`term-key-${entry.id}`)
        .flex_none()
        .h(KEY_HEIGHT)
        .min_w(KEY_HEIGHT)
        .px(8)
        .flex()
        .items_center()
        .justify_center()
        .rounded(SIZES.radius.chip)
        .bg(t.raise)
        .text_size(TYPE.mono.chip)
        .text_color(t.t2)
        .tooltip(entry.tip)
        .when(reason === null, (el) =>
          el
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_click((_event, cx) => this.press(entry.id, cx))
        )
        .child(entry.label)
    );
    return h_flex()
      .w_full()
      .flex_none()
      .flex_wrap()
      .px(CARD_MARGIN + 2)
      .py(6)
      .gap(6)
      .when(reason !== null, (el) => el.opacity(DISABLED_OPACITY))
      .children(chips);
  }

  inputView(paint, reason) {
    const { t } = paint;
    if (reason !== null)
      return inFont(div(), paint.fonts.body)
        .id("term-disabled")
        .flex_1()
        .min_w_0()
        .min_h(PILL_HEIGHT)
        .text_size(TYPE.body.composer)
        .text_color(t.t3)
        .child(reason);
    const field = inFont(Textarea.new(this.state), paint.fonts.mono)
      .w_full()
      .text_size(TYPE.mono.code)
      .text_color(t.t1);
    const placeholder = inFont(div(), paint.fonts.mono)
      .id("term-placeholder")
      .absolute()
      .left(0)
      .top(0)
      .text_size(TYPE.mono.code)
      .text_color(t.t3)
      .child(PLACEHOLDER);
    return div()
      .relative()
      .flex_1()
      .min_w_0()
      .child(field)
      .when(this.state.value() === "", (el) => el.child(placeholder));
  }

  runButton(paint, ready) {
    const { t } = paint;
    return h_flex()
      .id("term-run")
      .flex_none()
      .w(BUTTON)
      .h(BUTTON)
      .items_center()
      .justify_center()
      .rounded(BUTTON / 2)
      .bg(ready ? t.blue : t.raise2)
      .text_size(TYPE.body.composer)
      .text_color(ready ? t.onAccent : t.t3)
      .tooltip(COPY.run)
      .when(ready, (el) => el.cursor_pointer().on_click((_event, cx) => this.clickRun(cx)))
      .child("⏎");
  }

  commandCard(paint, reason) {
    const { t } = paint;
    const ready = reason === null && this.state.value().trim() !== "";
    return v_flex()
      .id("term-command")
      .flex_none()
      .w_full()
      .on_key_down((event, cx) => this.onKey(event, cx))
      .on_modifiers_changed((event) => {
        this.shiftHeld = event.modifiers.shift;
      })
      .child(
        h_flex()
          .mx(CARD_MARGIN)
          .mb(CARD_GAP)
          .px(14)
          .py(8)
          .gap(8)
          .items_center()
          .rounded(SIZES.radius.input)
          .bg(t.input)
          .border(1)
          .border_color(this.focused ? t[FOCUS_RING] : t.ring)
          .child(
            inFont(div(), paint.fonts.mono)
              .flex_none()
              .text_size(TYPE.mono.code)
              .text_color(t.t3)
              .child(PROMPT_GLYPH)
          )
          .child(this.inputView(paint, reason))
          .child(this.runButton(paint, ready))
      );
  }

  render() {
    return timed("termpane", () => this.build());
  }

  build() {
    const paint = paintOf(this.props.look);
    if (!paint || this.props.shell == null || this.state === undefined) return div().flex_1();
    const reason = this.reason();
    return v_flex()
      .id("term-pane")
      .flex_1()
      .min_h_0()
      .w_full()
      .child(this.toolbar(paint))
      .child(this.screen(paint))
      .when(this.error !== null, (el) =>
        el.child(
          inFont(div(), paint.fonts.body)
            .px(CARD_MARGIN + 14)
            .pt(6)
            .text_size(TYPE.body.meta)
            .text_color(paint.t.red)
            .child(this.error)
        )
      )
      .child(this.keyRow(paint, reason))
      .child(this.commandCard(paint, reason));
  }
}
