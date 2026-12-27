import { div, svg } from "gpui-kit";
import { glyph, inFont } from "../../../../shared/ui/bands.js";
import { MOTION, SIZES, SPINNER, TYPE } from "../../../../shared/theme/tokens.js";
import { CLOCK_WIDTH, METER_GAP } from "../../../../shared/ui/composer-box.js";
import { pulsing, spinning } from "../../../../shared/ui/pulse.js";
import { LEVEL_MS, pushLevel, quiet, stepOf, voiceMeter } from "./components/meter.js";
import {
  IDLE,
  TOOLTIP,
  TOOLTIP_BUSY,
  TOOLTIP_RECORDING,
  clockText,
  elapsedOf,
  isActive,
  pillKind,
  reduce,
} from "./voice.model.js";

/** @type {[number, number]} */
const MIC_SIZE = [10, 13];
const DOT = 8;
const SPINNER_SIZE = 13;
const BEAT_MS = 1000;
const METER_HEIGHT = 24;

export class VoiceControl {
  constructor({ makeRunner, now = Date.now, onInsert, onNotice }) {
    this.makeRunner = makeRunner;
    this.runner = null;
    this.now = now;
    this.onInsert = onInsert;
    this.onNotice = onNotice;
    /** @type {Record<string, any>} */
    this.state = IDLE;
    this.sessions = new Map();
    this.counter = 0;
    this.shown = "";
    this.beatAt = 0;
    this.levels = quiet();
    this.meter = null;
    this.reading = false;
    this.still = false;
  }

  active() {
    return isActive(this.state);
  }

  clock() {
    return clockText(elapsedOf(this.state, this.now()));
  }

  press(cx) {
    this.counter += 1;
    this.dispatch({ type: "press", id: this.counter, now: this.now() }, cx);
  }

  cancel(cx) {
    if (!this.active()) return false;
    this.dispatch({ type: "cancel" }, cx);
    return true;
  }

  tick(cx) {
    this.dispatch({ type: "tick", now: this.now() }, cx);
    this.beat();
    const text = this.clock();
    const changed = text !== this.shown;
    this.shown = text;
    return changed;
  }

  beat() {
    const now = this.now();
    if (this.state.phase !== "recording" || now - this.beatAt < BEAT_MS) return;
    this.beatAt = now;
    this.sessions.get(this.state.id)?.then(
      (session) => session.beat(),
      () => null
    );
  }

  sweep() {
    return this.ready().sweep();
  }

  dispatch(event, cx) {
    const step = reduce(this.state, event);
    const moved = step.state !== this.state;
    this.state = step.state;
    this.syncMeter(cx);
    for (const effect of step.effects) this.run(effect, cx);
    if (moved || step.effects.length > 0) cx.notify();
  }

  syncMeter(cx) {
    const recording = this.state.phase === "recording";
    if (recording && this.meter === null)
      this.meter = cx.timer.every(LEVEL_MS, (task) => this.sample(task));
    if (recording || this.meter === null) return;
    this.meter.cancel();
    this.meter = null;
    this.levels = quiet();
  }

  async sample(task) {
    if (this.reading || this.state.phase !== "recording") return;
    const { id } = this.state;
    this.reading = true;
    const db = await this.sessions
      .get(id)
      ?.then((session) => session.level())
      .catch(() => null);
    this.reading = false;
    if (typeof db !== "number" || this.state.phase !== "recording" || this.state.id !== id) return;
    const next = pushLevel(this.levels, stepOf(db));
    const changed = next.join() !== this.levels.join();
    this.levels = next;
    if (changed && !this.still) task.notify();
  }

  run(effect, cx) {
    EFFECTS[effect.type](this, effect, cx);
  }

  start(id, cx) {
    const opening = this.open();
    this.sessions.set(id, opening);
    cx.spawn(async (task) => {
      const result = await opening.then(
        (session) => session.done,
        (error) => ({ ok: false, reason: error?.reason ?? "failed" })
      );
      this.dispatch({ type: "recorded", id, ...result }, task);
      if (!result.ok)
        await opening.then(
          (session) => session.discard(),
          () => null
        );
    });
  }

  ready() {
    if (this.runner === null) this.runner = this.makeRunner();
    return this.runner;
  }

  async open() {
    return this.ready().open();
  }

  transcribe(id, cx) {
    const opening = this.sessions.get(id);
    cx.spawn(async (task) => {
      const session = await opening;
      const outcome = await session.transcribe().then(
        (text) => ({ type: "transcribed", id, text }),
        () => ({ type: "failed", id, reason: "failed" })
      );
      this.sessions.delete(id);
      this.dispatch(outcome, task);
    });
  }

  discard(id) {
    const opening = this.sessions.get(id);
    this.sessions.delete(id);
    opening?.then(
      async (session) => {
        await session.stop();
        await session.done;
        await session.discard();
      },
      () => null
    );
  }

  /**
   * @param {any} paint
   * @param {{ action: any, base: any, onPress: any, disabled?: boolean, reason?: string | null, tooltip?: string }} options
   */
  button(paint, { action, base, onPress, disabled, reason, tooltip }) {
    this.still = paint.reduceMotion === true;
    const kind = pillKind({ state: this.state, disabled });
    return BUTTONS[kind](this, paint, { action, base, onPress, reason, tooltip });
  }

  meterRow(paint, bars) {
    this.still = paint.reduceMotion === true;
    const clock = inFont(div(), paint.fonts.mono)
      .flex_none()
      .w(CLOCK_WIDTH)
      .text_size(TYPE.body.meta)
      .text_color(paint.t.t2)
      .child(this.clock());
    const track = div()
      .flex_1()
      .min_w_0()
      .overflow_hidden()
      .flex()
      .items_center()
      .child(voiceMeter(this.levels, paint, bars));
    return div()
      .flex()
      .items_center()
      .gap(METER_GAP)
      .w_full()
      .h(METER_HEIGHT)
      .child(track)
      .child(clock);
  }
}

function micIcon(paint) {
  return glyph("mic", MIC_SIZE, paint.t.t2);
}

function recordingDot(paint) {
  const [from, to] = MOTION.pulseRange;
  const mark = div().flex_none().w(DOT).h(DOT).rounded(SIZES.radius.pill).bg(paint.t.red);
  return pulsing(mark, { from, to, period: MOTION.pulseMs }, { reduced: paint.reduceMotion });
}

function spinner(paint) {
  const arc = svg(SPINNER).flex_none().w(SPINNER_SIZE).h(SPINNER_SIZE).text_color(paint.t.t2);
  return spinning(arc, MOTION.spinMs, { reduced: paint.reduceMotion });
}

const EFFECTS = {
  start: (control, effect, cx) => control.start(effect.id, cx),
  stop: (control, effect) =>
    control.sessions.get(effect.id)?.then(
      (session) => session.stop(),
      () => null
    ),
  transcribe: (control, effect, cx) => control.transcribe(effect.id, cx),
  discard: (control, effect) => control.discard(effect.id),
  insert: (control, effect, cx) => control.onInsert(effect.text, cx),
  notice: (control, effect, cx) => control.onNotice(effect.text, cx),
};

const BUTTONS = {
  idle: (_control, paint, { action, onPress, tooltip = TOOLTIP }) =>
    action("composer-voice", paint, onPress).tooltip(tooltip).child(micIcon(paint)),
  disabled: (_control, paint, { base, reason }) =>
    base("composer-voice", paint)
      .when(typeof reason === "string", (el) => el.tooltip(reason))
      .child(micIcon(paint)),
  recording: (_control, paint, { action, onPress }) =>
    action("composer-voice", paint, onPress).tooltip(TOOLTIP_RECORDING).child(recordingDot(paint)),
  busy: (_control, paint, { base }) =>
    base("composer-voice", paint).tooltip(TOOLTIP_BUSY).child(spinner(paint)),
};
