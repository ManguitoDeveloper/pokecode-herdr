import { capable, harnessOf } from "../../../shared/lib/harness/harness.js";
import { notRunning } from "../utils/chat.js";
import { STATES } from "../utils/screen-state.js";
import { allowedCommand, cleanTyped, isCommand } from "../utils/typed-text.js";
import { OUTCOME, QUIET, createSendCheck } from "./typed-check.js";
import { OPEN_LIMIT_MS, createTypedSetting } from "./typed-setting.js";

export const COMMAND_REFUSED = "Type that one in the terminal";
export const NOT_SUBMITTED = "Your text is in the terminal's box. Press Enter there to send it.";
export const ENTER_LATE =
  "An Enter may still reach the terminal in the next few seconds. " +
  "Do not type there until it does, then check what it answered.";
export const UNCHECKED =
  "PokeCode could not check that your message was sent. " +
  "Look at the terminal before sending it again.";

export const draftKept = (name) =>
  `${name}'s box already has text, so nothing was sent. Send or clear it in the terminal`;
export const notWorking = (name) => `${name} is not working, so there is nothing to stop`;
export const stopThere = (name) => `Stop it in the ${name} terminal`;
export const movedOn = (name) =>
  `${name} changed while your message was on its way, so nothing was sent. Try again.`;
export const changeThere = (name) => `Change that in the ${name} terminal`;
export const answerThere = (name) => `Answer in the ${name} terminal`;

export const SOMEONE_TYPING = "Someone is typing in that terminal, try again.";
export const BUSY_CODE = "busy";
export const agentWorking = (name) => `${name} is working. Send this when it finishes.`;
export const notReady = (name) => `${name} is not ready for a message. Look at the terminal.`;
export const SEND_LIMIT_MS = 8000;
export const DONE_LIMIT_MS = 1500;

const TAKES_TEXT = new Set([STATES.input, STATES.working]);
const MISMATCH = /, not idle$/;
const RECENT_MS = 2000;
const STOP_TRIES = 3;
const STOP_MS = 300;

const busy = (name) => Object.assign(new Error(agentWorking(name)), { code: BUSY_CODE });

const FAILED = Object.freeze({
  [OUTCOME.held]: () => Object.assign(new Error(NOT_SUBMITTED), { unsent: true }),
  [OUTCOME.unknown]: () => Object.assign(new Error(UNCHECKED), { unchecked: true }),
  [OUTCOME.late]: () => Object.assign(new Error(ENTER_LATE), { unchecked: true }),
  [OUTCOME.typing]: () => new Error(SOMEONE_TYPING),
});

function replyOf(stdout) {
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

/** @param {{ [key: string]: any }} options */
export function createTypedSend({
  call,
  sendWithin,
  quietKeys,
  guard,
  present,
  sleep,
  now,
  harnessAt,
  readerFor,
  saveScreen,
  waits,
}) {
  const nameOf = (address) => harnessOf(harnessAt(address)).name;
  const stops = new Map();
  const sentAt = new Map();
  const checking = createSendCheck({ quietKeys, sleep, look, stateOf });
  const justSent = (address) => now() - (sentAt.get(address) ?? -Infinity) < RECENT_MS;

  function pinned(address, allowed = guard) {
    const id = harnessAt(address);
    const name = harnessOf(id).name;
    const check = () => {
      allowed(address);
      if (harnessAt(address) !== id) throw new Error(notRunning(name));
    };
    const commands = capable(harnessOf(id), "slashCommands");
    return { name, check, commands, reader: readerFor(id) };
  }

  async function look(address, pin) {
    pin.check();
    const text = String(await call(["read", "--", address]));
    return { text, read: pin.reader.readScreen(text) };
  }

  function refuseAsked(pin, read) {
    if (read.state === STATES.ask) throw new Error(pin.reader.copy.asking);
    if (read.state === STATES.dialog) throw new Error(pin.reader.copy.dialog(read.dialog));
    if (read.state === STATES.shell) throw new Error(pin.reader.copy.shellMode);
  }

  async function keep(text) {
    try {
      await saveScreen(text);
    } catch {
      return;
    }
  }

  async function boxOf(address, pin, { tries, ms, missing }) {
    let last = "";
    for (let attempt = 0; attempt < tries; attempt += 1) {
      if (attempt > 0) await sleep(ms);
      const { text, read } = await look(address, pin);
      refuseAsked(pin, read);
      if (TAKES_TEXT.has(read.state)) return { read, text };
      last = text;
    }
    await keep(last);
    throw new Error(missing);
  }

  async function stateOf(address) {
    const facts = await call(["get", "--", address]).then(replyOf, () => null);
    const state = facts?.status?.state;
    return typeof state === "string" ? state : null;
  }

  async function liveState(address, pin) {
    const state = await stateOf(address);
    if (state === null) throw new Error(notRunning(pin.name));
    if (state === "blocked") throw new Error(pin.reader.copy.asking);
    return state;
  }

  async function ready(address, pin) {
    const missing = pin.reader.copy.noInputBox;
    const { read, text } = await boxOf(address, pin, { ...waits.live, missing });
    if (read.state === STATES.working) throw busy(pin.name);
    if (read.draft?.empty !== true) throw new Error(draftKept(pin.name));
    const state = await liveState(address, pin);
    if (state === "working") throw busy(pin.name);
    if (!QUIET.has(state)) throw new Error(notReady(pin.name));
    return { state, before: text };
  }

  async function dispatch(address, pin, text) {
    const { state, before } = await ready(address, pin);
    pin.check();
    const idleLimit = isCommand(text) ? OPEN_LIMIT_MS : SEND_LIMIT_MS;
    const [gate, limit] = state === "idle" ? [["--if", "idle"], idleLimit] : [[], DONE_LIMIT_MS];
    const at = now();
    try {
      const stdout = await sendWithin(["send", ...gate, "--", address, text], limit);
      return { before, started: replyOf(stdout)?.started === true };
    } catch (error) {
      if (now() - at >= limit) return { before, timedOut: true };
      if (!MISMATCH.test(error.message)) throw error;
      await ready(address, pin);
      throw new Error(movedOn(pin.name));
    }
  }

  async function workingBox(address, pin) {
    for (let attempt = 0; ; attempt += 1) {
      const { read } = await look(address, pin);
      if (read.state === STATES.working) return;
      if (attempt >= STOP_TRIES || !justSent(address)) throw new Error(notWorking(pin.name));
      await sleep(STOP_MS);
    }
  }

  const settings = createTypedSetting({
    sendWithin,
    quietKeys,
    sleep,
    pinned: (address) => pinned(address, present),
    ready,
    look,
  });

  return {
    ...settings,
    nameOf,
    justSent,
    async send(address, raw) {
      const message = cleanTyped(raw);
      const pin = pinned(address);
      const known = pin.commands && allowedCommand(message, pin.reader.commands);
      if (isCommand(message) && !known) throw new Error(COMMAND_REFUSED);
      const before = stops.get(address);
      const stopped = () => stops.get(address) !== before;
      sentAt.set(address, now());
      const sent = await dispatch(address, pin, message);
      sentAt.set(address, now());
      const check = checking.outcome(address, pin, { ...sent, message, stopped });
      const outcome = await check.catch(() => OUTCOME.unknown);
      if (outcome !== OUTCOME.sent) throw FAILED[outcome]();
    },
    async peek(address) {
      const pin = pinned(address);
      const { text, read } = await look(address, pin);
      const quiet = read.state === STATES.input && read.draft?.empty === true;
      return { quiet, stopped: pin.reader.stopped(text), fresh: pin.reader.fresh(text) };
    },
    async stop(address) {
      stops.set(address, (stops.get(address) ?? 0) + 1);
      const pin = pinned(address);
      await workingBox(address, pin);
      await liveState(address, pin);
      pin.check();
      await call(["keys", "--", address, "esc"]);
    },
    async awaitInput(address) {
      const pin = pinned(address);
      await boxOf(address, pin, { ...waits.input, missing: pin.reader.copy.starting });
    },
  };
}
