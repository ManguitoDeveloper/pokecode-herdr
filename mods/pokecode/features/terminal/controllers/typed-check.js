import { STATES } from "../utils/screen-state.js";
import { isCommand } from "../utils/typed-text.js";

export const HOLD_MS = 500;

export const OUTCOME = Object.freeze({
  sent: "sent",
  held: "held",
  unknown: "unknown",
  typing: "typing",
  late: "late",
});

export const QUIET = new Set(["idle", "done"]);

const SUBMIT_TRIES = 5;
const SUBMIT_MS = 200;
const TAKES_TEXT = new Set([STATES.input, STATES.working]);

const openedDialog = (read) => read.state === STATES.dialog && !read.dialog.completion;

const holds = (reader, { text, read }, message) =>
  TAKES_TEXT.has(read.state) && reader.stillHolds(text, message);

const kept = (pin, shown, message) =>
  holds(pin.reader, shown, message) ? OUTCOME.held : OUTCOME.unknown;

function went(reader, { text, read }, message) {
  if (read.state === STATES.ask) return true;
  if (read.state === STATES.dialog) return openedDialog(read) && isCommand(message);
  if (!TAKES_TEXT.has(read.state)) return false;
  return reader.boxEmptied(text) || reader.showsQueued(text, message);
}

/** @param {{ [key: string]: any }} options */
export function createSendCheck({ quietKeys, sleep, look, stateOf }) {
  const quiet = async (address) => QUIET.has(await stateOf(address));

  async function settled(address, pin, message) {
    let shown = null;
    for (let attempt = 0; attempt < SUBMIT_TRIES; attempt += 1) {
      await sleep(SUBMIT_MS);
      shown = await look(address, pin);
      if (went(pin.reader, shown, message)) return { sent: true, shown };
    }
    return { sent: false, shown };
  }

  async function nudge(address, pin, { message, stopped }) {
    pin.check();
    const clear = await quietKeys.quiet(address).catch(() => false);
    const state = await stateOf(address);
    if (!QUIET.has(state)) return OUTCOME.unknown;
    const fresh = await look(address, pin);
    if (went(pin.reader, fresh, message)) return OUTCOME.sent;
    const ready = clear && fresh.read.state === STATES.input && !stopped();
    if (!ready || kept(pin, fresh, message) !== OUTCOME.held) return kept(pin, fresh, message);
    pin.check();
    const arrived = await quietKeys.press(address, ["enter"]).catch(() => true);
    const after = await settled(address, pin, message);
    if (after.sent) return OUTCOME.sent;
    return arrived ? kept(pin, after.shown, message) : OUTCOME.late;
  }

  async function submitted(address, pin, { message, started, stopped }) {
    const first = await settled(address, pin, message);
    if (first.sent) return OUTCOME.sent;
    if (kept(pin, first.shown, message) !== OUTCOME.held) return OUTCOME.unknown;
    if (!started) return nudge(address, pin, { message, stopped });
    return (await quiet(address)) ? OUTCOME.held : OUTCOME.unknown;
  }

  async function opened(address, pin) {
    for (let attempt = 0; attempt < SUBMIT_TRIES; attempt += 1) {
      await sleep(SUBMIT_MS);
      const { read } = await look(address, pin);
      if (openedDialog(read) || read.state === STATES.ask) return true;
    }
    return false;
  }

  async function afterLimit(address, pin, { message, stopped, before }) {
    if (isCommand(message) && (await opened(address, pin))) return OUTCOME.sent;
    await sleep(HOLD_MS);
    const shown = await look(address, pin);
    const { read, text } = shown;
    if (holds(pin.reader, shown, message))
      return kept(pin, shown, message) === OUTCOME.held
        ? nudge(address, pin, { message, stopped })
        : OUTCOME.unknown;
    const echoed =
      pin.reader.sentRows(text, message).echoes > pin.reader.sentRows(before, message).echoes;
    if (read.state === STATES.working)
      return echoed || pin.reader.showsQueued(text, message) ? OUTCOME.sent : OUTCOME.unknown;
    if (read.state !== STATES.input) return OUTCOME.unknown;
    if (read.draft?.empty === false) return OUTCOME.typing;
    if (echoed) return OUTCOME.sent;
    const same = pin.reader.history(text) === pin.reader.history(before);
    return same ? OUTCOME.typing : OUTCOME.unknown;
  }

  return {
    outcome: (address, pin, sent) =>
      sent.timedOut ? afterLimit(address, pin, sent) : submitted(address, pin, sent),
  };
}
