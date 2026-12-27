import { harnessOf } from "../../../shared/lib/harness/harness.js";
import { notRunning } from "../utils/chat.js";
import { ASK_SETTLE_MS, recordOf } from "../utils/typed-ask.js";
import { STATES } from "../utils/screen-state.js";
import { readerOf } from "../utils/reader/reader.registry.js";
import { BUSY, GONE, HUMAN_QUIET_MS, NOT_MOVED, TYPING, UNAVAILABLE } from "./answer.js";
import { ENTER_LATE } from "./typed-send.js";

export const UNCONFIRMED =
  "PokeCode could not confirm your answer. Look at the terminal before doing anything else.";
export const NOT_PRESSED =
  "Someone is typing in that terminal, so your answer was not sent. " +
  "The highlight may jump to the first choice. Check it before you press Enter.";
export const NOT_LIVE =
  "PokeCode is not following this chat live, so your answer was not sent. Answer in the terminal.";
export const CHECKING =
  "PokeCode is still checking this question against the chat. Try again in a moment.";
export const ARROW_UNSURE =
  "An arrow is still on its way to the terminal and may move the highlight. " +
  "Answer there, and check the highlight before you press Enter.";
export const ARROW_WAIT_MS = 60000;
const TRIES = 10;
const WAIT_MS = 300;
const LEFT = new Set([STATES.input, STATES.working]);

const refused = (code, message) => ({ ok: false, code, message, warn: null });
const SENT_ANSWER = Object.freeze({ ok: true, code: "sent", message: null, warn: null });

const movesBetween = (from, to) => Array(Math.abs(to - from)).fill(to > from ? "down" : "up");

/** @param {{ route: () => any, sleep: (ms: number) => Promise<any>, now?: () => number, quiet?: (address: string) => number | null, tools?: (address: string) => any[], live?: (address: string) => boolean, harnessAt: (address: string) => string }} options */
export function createTypedAnswerer({
  route,
  sleep,
  now = Date.now,
  quiet = () => null,
  tools = () => [],
  live = () => false,
  harnessAt,
}) {
  const inflight = new Map();
  const arrows = new Map();
  const answered = new Map();
  const own = new Map();
  const onScreen = new Map();

  function noteShown(address, prompt) {
    if (prompt === null) {
      onScreen.delete(address);
      return;
    }
    if (onScreen.get(address)?.key !== prompt.key)
      onScreen.set(address, { key: prompt.key, at: now() });
  }

  function settled(address, { key }) {
    const seen = onScreen.get(address);
    return seen?.key === key && now() - seen.at >= ASK_SETTLE_MS;
  }

  function unproven(address, prompt, detail) {
    if (!live(address)) return refused("unavailable", NOT_LIVE);
    const record = recordOf(prompt, tools(address));
    if (record.trusted && record.detail === detail) return null;
    return refused("unavailable", UNAVAILABLE);
  }

  const readerAt = (address) => readerOf(inflight.get(address));
  const look = async (address) => readerAt(address).readScreen(String(await route().read(address)));

  async function cursorAt(address, shown, index) {
    for (let attempt = 0; attempt < TRIES; attempt += 1) {
      const { prompt } = await look(address);
      if (prompt?.key !== shown.key) return { stop: refused("gone", GONE) };
      if (prompt.cursor === index) return { prompt };
      await sleep(WAIT_MS);
    }
    return { stop: refused("stopped", NOT_MOVED) };
  }

  async function left(address, shown) {
    for (let attempt = 0; attempt < TRIES; attempt += 1) {
      const read = await look(address).catch(() => null);
      if (LEFT.has(read?.state)) return SENT_ANSWER;
      if (read?.prompt && read.prompt.key !== shown.key) return SENT_ANSWER;
      await sleep(WAIT_MS);
    }
    return refused("unconfirmed", UNCONFIRMED);
  }

  async function walk(address, shown, index) {
    const moves = movesBetween(shown.cursor, index);
    if (moves.length === 0) return { prompt: shown };
    const arrived = await route()
      .press(address, moves)
      .catch(() => false);
    if (arrived) return cursorAt(address, shown, index);
    arrows.set(address, { key: shown.key, target: index, at: now() });
    return { stop: refused("late", ARROW_UNSURE) };
  }

  function arrowPending(address, { prompt, state }) {
    const arrow = arrows.get(address);
    if (arrow === undefined) return false;
    const idle = quiet(address);
    if (idle !== null) arrow.at = Math.max(arrow.at, now() - idle);
    const gone = prompt ? prompt.key !== arrow.key : LEFT.has(state);
    const landed = prompt?.cursor === arrow.target;
    if (!gone && !landed && now() - arrow.at < ARROW_WAIT_MS) return true;
    arrows.delete(address);
    return false;
  }

  function changedHands(address) {
    const id = inflight.get(address);
    if (harnessAt(address) !== id) return refused("refused", notRunning(harnessOf(id).name));
    const reason = route().reason(address);
    return reason === null ? null : refused("refused", reason);
  }

  async function press(address, shown, index, detail) {
    if (!(await route().quiet(address))) return refused("typing", NOT_PRESSED);
    const { prompt } = await look(address);
    if (prompt?.key !== shown.key) return refused("gone", GONE);
    const walked = await walk(address, prompt, index);
    const stopped =
      walked.stop ?? changedHands(address) ?? unproven(address, walked.prompt, detail);
    if (stopped !== null) return stopped;
    answered.set(address, shown.key);
    own.set(address, shown.key);
    const arrived = await route()
      .press(address, ["enter"])
      .catch(() => true);
    const outcome = arrived ? await left(address, shown) : refused("unconfirmed", ENTER_LATE);
    if (outcome.ok) {
      answered.delete(address);
      onScreen.delete(address);
    }
    if (!outcome.ok) own.delete(address);
    return outcome;
  }

  function blocked(address, shown) {
    const reason = route().reason(address);
    if (reason !== null) return refused("refused", reason);
    if (!shown) return refused("unavailable", UNAVAILABLE);
    if (inflight.has(address)) return refused("busy", BUSY);
    const idle = quiet(address);
    if (idle !== null && idle < HUMAN_QUIET_MS) return refused("typing", TYPING);
    if (answered.get(address) === shown.key) return refused("duplicate", UNCONFIRMED);
    if (!live(address)) return refused("unavailable", NOT_LIVE);
    return settled(address, shown) ? null : refused("early", CHECKING);
  }

  async function run(address, shown, choice) {
    const read = await look(address);
    if (arrowPending(address, read)) return refused("late", ARROW_UNSURE);
    const fresh = read.prompt;
    if (fresh?.key !== shown.key) return refused("gone", GONE);
    const index = fresh.options.findIndex((option) => option.n === choice?.n && option.offered);
    const { trusted, detail } = recordOf(fresh, tools(address));
    if (index === -1 || !trusted) return refused("unavailable", UNAVAILABLE);
    return press(address, fresh, index, detail);
  }

  return {
    busy: (address) => inflight.has(address),
    async answer({ address, shown, choice }) {
      const stop = blocked(address, shown);
      if (stop !== null) return stop;
      inflight.set(address, harnessAt(address));
      try {
        return await run(address, shown, choice);
      } catch (error) {
        return refused("failed", String(error?.message ?? error));
      } finally {
        inflight.delete(address);
      }
    },
    pressed(address, key) {
      const mine = own.has(address) && own.get(address) === key;
      if (mine) own.delete(address);
      return mine;
    },
    observe(address, prompt, state = null) {
      if (prompt !== null && prompt.key !== arrows.get(address)?.key) arrows.delete(address);
      const over = prompt === null ? LEFT.has(state) : prompt.key !== answered.get(address);
      if (over) answered.delete(address);
      noteShown(address, prompt);
    },
  };
}
