import { pendingFor } from "../utils/chat.js";
import { CLAUDE_COPY } from "../utils/reader/reader.constants.js";
import {
  CHANGED,
  INVALID,
  LOST,
  TOO_LONG,
  MAX_MOVES,
  freshMemory,
  nextMove,
  wantedOf,
} from "../utils/batch.js";
import {
  parseScreen,
  planFor,
  samePrompt,
  unmoved,
  verifies,
  verifiesCursor,
} from "../utils/prompt.js";

export const GONE = "Already answered in the terminal";
export const BUSY = "An answer is already on its way";
export const SENT = "This prompt already got an answer";
export const NOT_SHOWN = "The terminal did not switch to the text field";
export const NOT_MOVED = "The terminal did not move to that choice";
export const UNAVAILABLE = "This choice cannot be answered from the chat";
export const TYPING = "Someone is typing in that terminal, answer there or wait a moment";
export const MOVING = "The terminal is still moving to your last choice. Try again in a moment";
export const HELD = CLAUDE_COPY.held;
export const TEXT_UNSEEN = "Check the terminal that your text went in";
const BATCH_TRIES = 10;
export const HUMAN_QUIET_MS = 3500;
export const PENDING_MS = 3500;
export const VERIFY_TRIES = 6;
const VERIFY_WAIT_MS = 150;
const CHECKED = Object.freeze({ checked: true });
const MOVING_KEYS = new Set(["up", "down", "left", "right", "tab"]);

const result = (ok, code, message = null, warn = null) => ({ ok, code, message, warn });

/** @param {{ quiet?: (...args: any[]) => any, tools?: (...args: any[]) => any, [key: string]: any }} options */
export function createAnswerer({
  route,
  sleep,
  now = Date.now,
  quiet = () => null,
  tools = () => [],
}) {
  const inflight = new Set();
  const answered = new Map();
  const unsure = new Map();
  const moving = new Map();

  const screen = async (address) => parseScreen(await route().read(address));

  const checks = { verify: verifies, cursor: verifiesCursor };
  const misses = { verify: NOT_SHOWN, cursor: NOT_MOVED };

  async function settled(address, shown, step) {
    for (let attempt = 0; attempt < VERIFY_TRIES; attempt += 1) {
      const fresh = await screen(address);
      if (checks[step.type](shown, fresh, step.n)) return fresh;
      if (!samePrompt(shown, fresh)) return null;
      await sleep(VERIFY_WAIT_MS);
    }
    return null;
  }

  function mayArrive(address, shown) {
    unsure.set(address, { key: shown.key, blankAt: null });
    return result(false, "unconfirmed", HELD);
  }

  async function counted(address, shown, gone, act) {
    if (!(await route().quiet(address))) return { stop: result(false, "typing", TYPING) };
    const fresh = await screen(address);
    if (!samePrompt(shown, fresh)) return { stop: gone };
    if (!unmoved(shown, fresh)) return { stop: result(false, "stopped", CHANGED) };
    return { arrived: await act() };
  }

  function expectMove(address, shown, keys, landed) {
    if (!keys.some((key) => MOVING_KEYS.has(key))) return;
    moving.set(address, { key: shown.key, question: shown.question, landed, at: now() });
  }

  function stillMoving(address, fresh) {
    const move = moving.get(address);
    if (move === undefined) return false;
    const waiting =
      fresh.key === move.key &&
      fresh.question === move.question &&
      !move.landed(fresh) &&
      now() - move.at < PENDING_MS;
    if (!waiting) moving.delete(address);
    return waiting;
  }

  async function landing(address, shown, move) {
    let last = shown;
    for (let attempt = 0; attempt < BATCH_TRIES; attempt += 1) {
      const fresh = await screen(address);
      if (move.final === true && !samePrompt(shown, fresh)) return { done: true };
      if (!samePrompt(shown, fresh)) return { message: LOST };
      if (move.expect(fresh)) return { prompt: fresh };
      last = fresh;
      await sleep(VERIFY_WAIT_MS);
    }
    return { message: last.raw === shown.raw ? NOT_MOVED : CHANGED };
  }

  const actFor = (address, move) => () => {
    if (move.text !== undefined) return route().typeForced(address, move.text, CHECKED);
    return route().keys(address, move.keys, CHECKED);
  };

  async function drive(address, first, wanted) {
    const memory = freshMemory();
    let shown = first;
    for (let moves = 0; moves < MAX_MOVES; moves += 1) {
      const move = nextMove(shown, wanted, memory);
      if (move.stop !== undefined) return result(false, "stopped", move.stop);
      const lost = result(false, "stopped", LOST);
      const sent = await counted(address, shown, lost, actFor(address, move));
      if (sent.stop !== undefined) return sent.stop;
      if (move.keys !== undefined) expectMove(address, shown, move.keys, move.expect);
      if (move.keys !== undefined && !sent.arrived) return mayArrive(address, shown);
      const landed = await landing(address, shown, move);
      if (landed.done === true) return result(true, "sent");
      if (landed.prompt === undefined) {
        if (!sent.arrived && landed.message !== LOST) return mayArrive(address, shown);
        return result(false, "stopped", landed.message);
      }
      shown = landed.prompt;
    }
    return result(false, "stopped", TOO_LONG);
  }

  async function runBatch(address, fresh, choice) {
    if (pendingFor(fresh, tools(address)) === null)
      return result(false, "unavailable", UNAVAILABLE);
    const wanted = wantedOf(choice.batch);
    if (wanted === null) return result(false, "unavailable", INVALID);
    const outcome = await drive(address, fresh, wanted);
    if (outcome.ok) answered.set(address, fresh.key);
    return outcome;
  }

  async function left(address, shown) {
    for (let attempt = 0; attempt < VERIFY_TRIES; attempt += 1) {
      if (!samePrompt(shown, await screen(address))) return true;
      await sleep(VERIFY_WAIT_MS);
    }
    return false;
  }

  function movedBy(plan, at) {
    const check = plan.slice(at + 1).find((step) => Object.hasOwn(checks, step.type));
    if (check === undefined) return () => false;
    return (fresh) => fresh.options[fresh.cursor]?.n === check.n;
  }

  async function run(address, shown, plan) {
    let current = shown;
    let warn = null;
    for (const [at, step] of plan.entries()) {
      if (Object.hasOwn(checks, step.type)) {
        current = await settled(address, shown, step);
        if (current === null) return result(false, "not_shown", misses[step.type]);
        continue;
      }
      const gone = result(false, "gone", GONE);
      const sent = await counted(address, current, gone, actFor(address, step));
      if (sent.stop !== undefined) return sent.stop;
      if (step.type === "keys") expectMove(address, current, step.keys, movedBy(plan, at));
      if (sent.arrived) continue;
      if (step.type !== "text" || !(await left(address, shown))) return mayArrive(address, shown);
      warn = TEXT_UNSEEN;
    }
    answered.set(address, shown.key);
    return result(true, "sent", null, warn);
  }

  function lockOf(address) {
    const lock = unsure.get(address);
    if (lock === undefined) return null;
    if (lock.blankAt === null || now() - lock.blankAt < PENDING_MS) return lock;
    unsure.delete(address);
    return null;
  }

  function refusal(address, shown) {
    const reason = route().reason(address);
    if (reason !== null) return result(false, "refused", reason);
    if (shown === null || shown === undefined) return result(false, "unavailable", UNAVAILABLE);
    if (inflight.has(address)) return result(false, "busy", BUSY);
    const idle = quiet(address);
    if (idle !== null && idle < HUMAN_QUIET_MS) return result(false, "typing", TYPING);
    if (answered.get(address) === shown.key) return result(false, "duplicate", SENT);
    if (lockOf(address)?.key === shown.key) return result(false, "unconfirmed", HELD);
    return null;
  }

  async function answer({ address, shown, choice }) {
    const refused = refusal(address, shown);
    if (refused !== null) return refused;
    inflight.add(address);
    try {
      const fresh = await screen(address);
      if (!samePrompt(shown, fresh)) return result(false, "gone", GONE);
      if (stillMoving(address, fresh)) return result(false, "busy", MOVING);
      if (fresh.kind === "batch" && choice?.batch !== undefined)
        return await runBatch(address, fresh, choice);
      const plan = planFor(fresh, choice);
      if (plan === null) return result(false, "unavailable", UNAVAILABLE);
      return await run(address, fresh, plan);
    } catch (error) {
      return result(false, "failed", String(error?.message ?? error));
    } finally {
      inflight.delete(address);
    }
  }

  function observeLock(address, prompt) {
    const lock = lockOf(address);
    if (lock === null) return;
    if (prompt === null) {
      lock.blankAt ??= now();
      return;
    }
    lock.blankAt = null;
    if (lock.key !== prompt.key) unsure.delete(address);
  }

  function observe(address, prompt) {
    if (prompt === null || answered.get(address) !== prompt.key) answered.delete(address);
    observeLock(address, prompt);
  }

  return { answer, observe, answered: (address) => answered.get(address) ?? null };
}
