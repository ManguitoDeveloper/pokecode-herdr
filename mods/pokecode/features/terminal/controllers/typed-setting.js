import { ANTIGRAVITY_EFFORTS } from "../../../shared/lib/harness/antigravity-controls.constants.js";
import { STATES } from "../utils/screen-state.js";
import { HeldPress, MODE_REFUSALS, SWITCHING_NOTICE, SwitchStopped } from "./mode.js";

export const OPEN_LIMIT_MS = 600;
const MODE_PRESS_CAP = 5;
const SETTLE_TRIES = 12;
const SETTLE_MS = 250;
const LIST_MS = 50;
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9 .-]{0,59}$/;
const MISMATCH = /, not idle$/;

export const pickLater = (name) => `${name} is working. Pick again when it finishes.`;
export const badValue = (name) => `That cannot be picked for ${name} here`;
export const listClosed = (name) => `${name} did not open its list. Check the terminal`;
export const listStuck = (name) => `${name}'s list did not move. Check the terminal`;
export const notListed = (name) => `${name}'s list does not show that choice`;
export const unconfirmed = (name) => `${name} did not confirm the change. Check the terminal`;
export const listOpen = (name) => `${name}'s list is still open in the terminal. Close it there`;
export const unknownMode = (name) => `Could not read ${name}'s mode. Check the terminal`;
export const stuckMode = (name) => `${name} did not change its mode. Check the terminal`;
export const noMode = (name, label) => `${label} is not available in this ${name} session`;

export const keyWaited = (name) =>
  `A key for ${name} had to wait and may still arrive. Check the terminal`;
export const typingBefore = (name) =>
  `Someone is typing in the ${name} terminal, so its mode was not changed. Try again`;
export const typingInList = (name) =>
  `Someone is typing in the ${name} terminal, so nothing was picked. Its list is still open there`;
export const unsure = (name, label) =>
  `${name} may now be in another mode, Auto included (last seen: ${label}). ` +
  "Check the mode in the terminal.";

class KeyLeftOver extends Error {}

class TypedStopped extends SwitchStopped {
  get notice() {
    return this.message;
  }
}

class ModeUnsure extends TypedStopped {
  get warn() {
    return true;
  }
}

const MATCHES = Object.freeze({
  model: (face, value) => face.modelName === value,
  effort: (face, value) => face.effort === value,
});

const VALID = Object.freeze({
  model: (value) => typeof value === "string" && MODEL_NAME.test(value),
  effort: (value) => ANTIGRAVITY_EFFORTS.includes(value),
});

/** @param {{ [key: string]: any }} options */
export function createTypedSetting({ sendWithin, quietKeys, sleep, pinned, ready, look }) {
  async function idle(address, pin) {
    try {
      const { state, before } = await ready(address, pin);
      return { state, face: pin.reader.faceOf(before) };
    } catch (error) {
      if (error.code === "busy") throw new Error(pickLater(pin.name));
      throw error;
    }
  }

  function refuseAsked(pin, read) {
    if (read.state === STATES.ask) throw new Error(pin.reader.copy.asking);
  }

  async function settle(address, pin, found, { failure, ms = LIST_MS }) {
    for (let attempt = 0; attempt < (SETTLE_TRIES * SETTLE_MS) / ms; attempt += 1) {
      await sleep(ms);
      const shown = await look(address, pin);
      refuseAsked(pin, shown.read);
      const value = found(shown);
      if (value !== null) return value;
    }
    throw new Error(typeof failure === "function" ? failure() : failure);
  }

  async function press(address, pin, key) {
    pin.check();
    if (!(await quietKeys.press(address, [key]))) throw new KeyLeftOver(keyWaited(pin.name));
  }

  async function pickerAt(address, pin, kind) {
    const { text, read } = await look(address, pin);
    refuseAsked(pin, read);
    const picker = pin.reader.pickerOf(text);
    if (picker?.kind !== kind) throw new Error(unconfirmed(pin.name));
    return picker;
  }

  async function open(address, pin, kind, state) {
    pin.check();
    const gate = state === "idle" ? ["--if", "idle"] : [];
    try {
      await sendWithin(["send", ...gate, "--", address, `/${kind}`], OPEN_LIMIT_MS);
    } catch (error) {
      if (MISMATCH.test(error.message)) throw new Error(pickLater(pin.name));
    }
    const shows = ({ text }) => (pin.reader.pickerOf(text)?.kind === kind ? true : null);
    await settle(address, pin, shows, { failure: listClosed(pin.name) });
  }

  async function walk(address, pin, { kind, wanted, field, listed, keys }) {
    let picker = await pickerAt(address, pin, kind);
    const cap = listed(picker).length;
    for (let presses = 0; picker[field] !== wanted; presses += 1) {
      const order = listed(picker);
      const goal = order.indexOf(wanted);
      const from = order.indexOf(picker[field]);
      if (goal === -1 || from === -1) throw new Error(notListed(pin.name));
      if (presses === cap) throw new Error(listStuck(pin.name));
      const before = picker[field];
      await press(address, pin, keys[Number(goal > from)]);
      const moved = ({ text }) => {
        const next = pin.reader.pickerOf(text);
        const changed = next?.kind === kind && ![before, null].includes(next[field]);
        return changed ? next : null;
      };
      picker = await settle(address, pin, moved, { failure: listStuck(pin.name) });
    }
  }

  const WALKS = Object.freeze({
    model: { field: "cursor", listed: (picker) => picker.names, keys: ["up", "down"] },
    effort: { field: "effort", listed: (picker) => picker.levels, keys: ["left", "right"] },
  });

  async function close(address, pin) {
    const showing = async () => pin.reader.pickerOf((await look(address, pin)).text) !== null;
    if (!(await showing())) return;
    await press(address, pin, "esc");
    for (let attempt = 0; attempt < SETTLE_TRIES; attempt += 1) {
      await sleep(SETTLE_MS);
      if (!(await showing())) return;
    }
    throw new Error(listOpen(pin.name));
  }

  async function choose(address, pin, kind, value) {
    const opened = await pickerAt(address, pin, kind);
    if (opened.cursor === value && opened.current === value) return false;
    pin.check();
    if (!(await quietKeys.quiet(address))) throw new KeyLeftOver(typingInList(pin.name));
    await walk(address, pin, { kind, wanted: value, ...WALKS[kind] });
    const picker = await pickerAt(address, pin, kind);
    if (picker[WALKS[kind].field] !== value) throw new Error(unconfirmed(pin.name));
    await press(address, pin, "enter");
    const done = ({ text, read }) => {
      const input = read.state === STATES.input && read.draft?.empty === true;
      return input && MATCHES[kind](pin.reader.faceOf(text), value) ? true : null;
    };
    await settle(address, pin, done, { failure: unconfirmed(pin.name) });
    return true;
  }

  const labelOf = (pin, mode) => pin.reader.modes.find((entry) => entry.value === mode)?.label;

  async function nextMode(address, pin, { current, pressing }) {
    const before = await idle(address, pin);
    if (before.face.mode !== current) throw new Error(stuckMode(pin.name));
    pin.check();
    pressing();
    await press(address, pin, "shift+tab");
    let seen = current;
    const changed = ({ text, read }) => {
      seen = pin.reader.faceOf(text).mode;
      if (read.state === STATES.unknown) return null;
      if (read.state !== STATES.input || read.draft?.empty !== true)
        throw new HeldPress(current, MODE_REFUSALS.astray);
      return seen !== current ? seen : null;
    };
    const failure = () => (seen === null ? unknownMode(pin.name) : stuckMode(pin.name));
    return settle(address, pin, changed, { failure, ms: SETTLE_MS });
  }

  async function modeNow(address, pin) {
    try {
      return pin.reader.faceOf((await look(address, pin)).text).mode;
    } catch {
      return null;
    }
  }

  async function halfway(address, pin, { reason, last }) {
    const observed = (await modeNow(address, pin)) ?? last;
    const why = reason.replace(/\.?( Check the terminal\.?)?$/, "");
    const said = `${why}. ${unsure(pin.name, labelOf(pin, observed))}`;
    return new ModeUnsure(said, observed);
  }

  async function cycle(address, pin, { from, target }) {
    let current = from;
    let pressed = false;
    const pressing = () => {
      pressed = true;
    };
    const visited = [current];
    try {
      if (current !== target && !(await quietKeys.quiet(address)))
        throw new Error(typingBefore(pin.name));
      for (let presses = 0; current !== target; presses += 1) {
        if (presses === MODE_PRESS_CAP) throw new Error(noMode(pin.name, labelOf(pin, target)));
        current = await nextMode(address, pin, { current, pressing });
        if (current !== target && visited.includes(current))
          throw new Error(noMode(pin.name, labelOf(pin, target)));
        visited.push(current);
      }
    } catch (error) {
      if (!pressed) throw new TypedStopped(error.message, current);
      throw await halfway(address, pin, { reason: error.message, last: current });
    }
    return current;
  }

  return {
    async setting(address, kind, value) {
      const pin = pinned(address);
      if (!Object.hasOwn(VALID, kind) || !VALID[kind](value)) throw new Error(badValue(pin.name));
      const { state, face } = await idle(address, pin);
      if (MATCHES[kind](face, value)) return { state: "set", text: value };
      await open(address, pin, kind, state);
      try {
        if (!(await choose(address, pin, kind, value))) await close(address, pin);
      } catch (error) {
        if (!(error instanceof KeyLeftOver)) await close(address, pin);
        throw error;
      }
      return { state: "set", text: value };
    },
    async mode(address, target, note = (_text) => {}) {
      const pin = pinned(address);
      if (labelOf(pin, target) === undefined) throw new Error(badValue(pin.name));
      const from = (await idle(address, pin)).face.mode;
      if (from === null) throw new Error(unknownMode(pin.name));
      if (from !== target) note(SWITCHING_NOTICE);
      return { mode: await cycle(address, pin, { from, target }) };
    },
  };
}
