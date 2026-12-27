import { stripHidden } from "../../../shared/utils/file-names.js";
import { mentionedPaths } from "../../composer/components/attach/attach.model.js";
import { refusedNotice } from "../../bench/guard.js";
import { fileRef, refsOf } from "../../bench/refs.js";
import { capable, harnessOf, DEFAULT_ID } from "../../../shared/lib/harness/harness.js";
import { reasonOf } from "../utils/chat.js";
import { cleanTyped } from "../utils/typed-text.js";
import { readerOf } from "../utils/reader/reader.registry.js";
import { STATES, dialogReason, readScreen } from "../utils/screen-state.js";
import {
  IDLE_STATES,
  SETTING_REFUSALS,
  echoCount,
  outcomeOf,
  queuedOn,
  refusalOf,
  settingText,
} from "../utils/setting.js";
import { parseScreen } from "../utils/prompt.js";
import { CLAUDE_COPY } from "../utils/reader/reader.constants.js";
import { HIDDEN_SHELL, createClaudeSend, hidesShellLine, programOf } from "./claude-send.js";
import {
  HELD_MS,
  HeldPress,
  MODE_REFUSALS,
  PRESS_CAP,
  SETTLE_MS,
  SETTLE_TRIES,
  SWITCHING_NOTICE,
  SwitchStopped,
  UnreachableMode,
  footerMode,
  modeRefusal,
  pressesTo,
} from "./mode.js";
import { KEY_LIMIT_MS, createQuietKeys } from "./quiet-key.js";
import {
  BUSY_CODE,
  SOMEONE_TYPING,
  answerThere,
  changeThere,
  createTypedSend,
  notWorking,
  stopThere,
} from "./typed-send.js";

export const CLIMBING_PATH = "That picture's path points outside its folder, so it was not sent";
export const UNSUPPORTED = "This is not available in a terminal chat";
export const BLANK_PASTE = "There is no text to type";
export const NOT_STOPPED = "Check the terminal: Claude may not have stopped";
export const NO_PATH = "hc did not say where the file landed";
export const NO_LINK = "The chat engine is not connected";
export const NO_FOLDER = "Can't check the attached files: this chat has no folder.";
export const STARTING = CLAUDE_COPY.starting;
export const ASK_WAITING = CLAUDE_COPY.asking;
export const NO_INPUT_BOX = CLAUDE_COPY.noInputBox;

const CONFIRM_TRIES = 8;
const CONFIRM_MS = 450;
const INPUT_TRIES = 20;
const INPUT_MS = 500;
export const LIVE_TRIES = 10;
export const LIVE_MS = 300;
const DIALOG_TRIES = 120;
const DIALOG_MS = 500;
const READ_LINES = "400";
const LINKED_OPS = new Set(["history", "models"]);

function screenRefusal(read) {
  if (read.state === STATES.dialog) return dialogReason(read.dialog);
  if (read.state === STATES.ask) return ASK_WAITING;
  return null;
}

const firstLine = (text) =>
  String(text ?? "")
    .trim()
    .split("\n")[0];

function describe(text) {
  const line = firstLine(text);
  try {
    return JSON.parse(line)?.error?.message ?? line;
  } catch {
    return line;
  }
}

export function pathOf(stdout) {
  let parsed = null;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    parsed = null;
  }
  if (typeof parsed?.path === "string" && parsed.path !== "") return parsed.path;
  const plain = firstLine(stdout);
  if (plain.startsWith("/")) return plain;
  return null;
}

function keysResult(stdout) {
  try {
    const { status, turn } = JSON.parse(stdout);
    return { status, turn };
  } catch {
    return null;
  }
}

export function composeText(text, paths) {
  const tail = paths.join(" ");
  if (tail === "") return text;
  if (text.trim() === "") return tail;
  return `${text.replace(/\s+$/, "")} ${tail}`;
}

/** @param {{ isLive?: (...args: any[]) => any, sleep?: (...args: any[]) => any, saveScreen?: (...args: any[]) => any, [key: string]: any }} options */
export function createTerminalRoute({
  hc,
  hcWithin = (args) => hc(args),
  readOnly = false,
  available = false,
  isLive = () => true,
  isStarting = () => false,
  sleep = () => Promise.resolve(),
  now = () => Date.now(),
  pressCap = PRESS_CAP,
  saveScreen = () => Promise.resolve(),
  saveGuestScreen = () => Promise.resolve(),
  harnessAt = () => DEFAULT_ID,
  isAnswering = (_address) => false,
  readerFor = readerOf,
}) {
  let ready = available;
  const changing = new Set();
  const tails = new Map();

  function queued(address, task) {
    const run = (tails.get(address) ?? Promise.resolve()).then(task);
    const tail = run.catch(() => {});
    tails.set(address, tail);
    tail.then(() => {
      if (tails.get(address) === tail) tails.delete(address);
    });
    return run;
  }

  async function call(args, run = hc) {
    if (args[0] === "send" && stripHidden(args.at(-1)).trim() === "") throw new Error(BLANK_PASTE);
    const result = await run(args);
    if (result.code !== 0)
      throw new Error(
        describe(result.stderr) ||
          describe(result.stdout) ||
          `hc ${args[0]} failed (${result.code})`
      );
    return result.stdout;
  }

  const typedInto = (address) => !capable(harnessOf(harnessAt(address)), "engineChat");

  const readerOfTab = (address) => readerFor(harnessAt(address));

  const reasonFor = (address) => {
    const name = typedInto(address) ? typed.nameOf(address) : null;
    const starting =
      name !== null && isStarting(address) ? readerOfTab(address).copy.starting : null;
    return reasonOf({ readOnly, available: ready, address, live: isLive(address), name, starting });
  };

  function guard(address) {
    const reason = reasonFor(address);
    if (reason !== null) throw new Error(reason);
  }

  async function factsOf(address) {
    const terminal = JSON.parse(await call(["get", "--", address]));
    const state = terminal.status?.state ?? null;
    return { state, turn: terminal.turn, ...programOf(terminal.foreground) };
  }

  const stateOf = async (address) => (await factsOf(address)).state;

  function free(address) {
    guard(address);
    if (changing.has(address)) throw new Error(SETTING_REFUSALS.busy);
  }

  function settled(address) {
    const sending = typedInto(address) && (tails.has(address) || typed.justSent(address));
    if (sending || isAnswering(address)) throw new Error(SETTING_REFUSALS.busy);
  }

  function switched(address, key, refusal) {
    const harness = harnessOf(harnessAt(address));
    if (!capable(harness, key)) throw new Error(refusal(harness.name));
  }

  function answering(address) {
    switched(address, "answer", answerThere);
    free(address);
  }

  const sendWithin = (args, ms) => call(args, () => hcWithin(args, ms));
  const quietKeys = createQuietKeys({ sendWithin, now });

  const typed = createTypedSend({
    call,
    sendWithin,
    quietKeys,
    now,
    guard: free,
    present: guard,
    sleep,
    harnessAt,
    readerFor,
    saveScreen: saveGuestScreen,
    waits: {
      live: { tries: LIVE_TRIES, ms: LIVE_MS },
      input: { tries: INPUT_TRIES, ms: INPUT_MS },
    },
  });

  const claude = createClaudeSend({
    sendWithin,
    read: async (address) => String(await call(["read", "--", address])),
    factsOf,
    guard,
    sleep,
    now,
  });

  const settingScreen = async (address) =>
    String(await call(["read", "--lines", READ_LINES, "--", address]));

  async function lastScreen(address, tries, ms) {
    let last = "";
    for (let attempt = 0; attempt < tries; attempt += 1) {
      if (attempt > 0) await sleep(ms);
      guard(address);
      last = String(await call(["read", "--", address]));
      const read = readScreen(last);
      const refused = screenRefusal(read);
      if (refused !== null) throw new Error(refused);
      if (read.state === STATES.input || read.state === STATES.working)
        return { ready: true, screen: last };
    }
    return { ready: false, screen: last };
  }

  async function keepScreen(screen) {
    try {
      await saveScreen(screen);
    } catch {
      return;
    }
  }

  async function liveInput(address) {
    const { ready, screen } = await lastScreen(address, LIVE_TRIES, LIVE_MS);
    if (ready) return screen;
    await keepScreen(screen);
    throw new Error(NO_INPUT_BOX);
  }

  async function confirm(address, kind, text, seen, note) {
    let tries = CONFIRM_TRIES;
    let asked = false;
    let queued = false;
    for (let attempt = 0; attempt < tries; attempt += 1) {
      await sleep(asked ? DIALOG_MS : CONFIRM_MS);
      guard(address);
      const shown = await settingScreen(address);
      const outcome = outcomeOf(kind, text, shown, seen);
      queued = queuedOn(kind, text, shown, seen);
      if (outcome.state === "confirm" && !asked) {
        asked = true;
        tries = attempt + DIALOG_TRIES;
        note(SETTING_REFUSALS.confirmHere);
      }
      if (outcome.state === "kept") throw new Error(SETTING_REFUSALS.kept);
      if (outcome.state === "set") return outcome;
      if (outcome.state === "error") throw new Error(outcome.text);
    }
    if (queued) return { state: "queued", text: null };
    throw new Error(asked ? SETTING_REFUSALS.notConfirmed : SETTING_REFUSALS.unconfirmed);
  }

  async function type(address, text, state) {
    guard(address);
    try {
      return await claude.command(address, text, state);
    } catch (error) {
      if (/, not (?:idle|working)$/.test(error.message)) throw new Error(SETTING_REFUSALS.moved);
      throw error;
    }
  }

  async function apply(address, kind, text, note) {
    const screen = await settingScreen(address);
    const state = await stateOf(address);
    const refusal = refusalOf({ state, screen, prompt: parseScreen(screen), kind });
    if (refusal !== null) throw new Error(SETTING_REFUSALS[refusal]);
    const givenUp = await type(address, text, state);
    if (state === "done" && (await stateOf(address).catch(() => null)) === "working")
      throw new Error(SETTING_REFUSALS.started);
    try {
      return await confirm(address, kind, text, { echoes: echoCount(screen, text) }, note);
    } catch (error) {
      if (givenUp && error.message === SETTING_REFUSALS.unconfirmed)
        throw new Error(SOMEONE_TYPING);
      throw error;
    }
  }

  const mayStillWork = (address) =>
    stateOf(address).then(
      (state) => !IDLE_STATES.has(state),
      () => true
    );

  async function interrupt(address) {
    const { state } = await claude.alive(address);
    const asked = parseScreen(await call(["read", "--", address])) !== null;
    if (state === "blocked" || asked) throw new Error(ASK_WAITING);
    if (state !== "working") throw new Error(notWorking("Claude Code"));
    free(address);
    const began = now();
    try {
      await sendWithin(["interrupt", "--", address], KEY_LIMIT_MS);
    } catch (error) {
      if (now() - began < KEY_LIMIT_MS) throw error;
      if (await mayStillWork(address)) throw new Error(NOT_STOPPED);
    }
  }

  async function look(address) {
    guard(address);
    const screen = await settingScreen(address);
    const { state, turn } = await factsOf(address);
    return { screen, turn, refusal: modeRefusal({ state, screen, prompt: parseScreen(screen) }) };
  }

  async function idleMode(address) {
    const { screen, turn, refusal } = await look(address);
    if (refusal !== null) throw new Error(SETTING_REFUSALS[refusal]);
    const mode = footerMode(screen);
    if (mode === null) throw new Error(MODE_REFUSALS.unreadable);
    if (!Number.isFinite(turn)) throw new Error(SETTING_REFUSALS.unknown);
    return { mode, turn };
  }

  async function settledMode(address, before) {
    for (let attempt = 0; attempt < SETTLE_TRIES; attempt += 1) {
      await sleep(SETTLE_MS);
      const seen = await idleMode(address);
      if (seen.mode !== before) return seen;
    }
    throw new Error(MODE_REFUSALS.stuck);
  }

  async function stillThere(address, before) {
    if (!(await quietKeys.quiet(address))) throw new Error(SOMEONE_TYPING);
    const { state, turn } = await factsOf(address);
    guard(address);
    const screen = String(await call(["read", "--", address]));
    const refusal = modeRefusal({ state, screen, prompt: parseScreen(screen) });
    if (refusal !== null) throw new Error(SETTING_REFUSALS[refusal]);
    if (footerMode(screen) !== before.mode || turn !== before.turn)
      throw new Error(SETTING_REFUSALS.moved);
  }

  async function press(address, before) {
    await stillThere(address, before);
    const began = now();
    let stdout = "";
    try {
      stdout = await sendWithin(["keys", "--json", "--", address, "shift+tab"], HELD_MS);
    } catch (error) {
      if (now() - began >= HELD_MS) throw new HeldPress(before.mode);
      throw new SwitchStopped(error.message, before.mode);
    }
    if (now() - began > HELD_MS) throw new HeldPress(before.mode);
    const result = keysResult(stdout);
    if (result === null || !IDLE_STATES.has(result.status) || result.turn !== before.turn)
      throw new HeldPress(before.mode, MODE_REFUSALS.astray);
  }

  async function cycleMode(address, target, note) {
    let current = await idleMode(address);
    if (pressesTo(current.mode, target) === null) throw new Error(MODE_REFUSALS.badMode);
    if (current.mode !== target) note(SWITCHING_NOTICE);
    const visited = [current.mode];
    try {
      for (let presses = 0; current.mode !== target; presses += 1) {
        if (presses === pressCap) throw new UnreachableMode(target, current.mode);
        await press(address, current);
        const settled = await settledMode(address, current.mode);
        if (settled.mode !== target && visited.includes(settled.mode))
          throw new UnreachableMode(target, settled.mode);
        visited.push(settled.mode);
        current = settled;
      }
    } catch (error) {
      if (error instanceof SwitchStopped) throw error;
      throw new SwitchStopped(error.message, current.mode);
    }
    return current.mode;
  }

  return {
    setAvailable(value) {
      ready = value === true;
    },
    reason: reasonFor,
    peek: (address) => typed.peek(address),
    clean: (_address, text) => cleanTyped(text),
    shellTrap: (address, text) => !typedInto(address) && hidesShellLine(text),
    send: (address, text) =>
      queued(address, async () => {
        free(address);
        if (typedInto(address)) return typed.send(address, text);
        if (hidesShellLine(text)) throw new Error(HIDDEN_SHELL);
        const before = await liveInput(address);
        free(address);
        await claude.message(address, cleanTyped(text), before);
      }),
    async stop(address) {
      free(address);
      switched(address, "stop", stopThere);
      if (typedInto(address)) return typed.stop(address);
      await interrupt(address);
    },
    async awaitInput(address) {
      if (typedInto(address)) return typed.awaitInput(address);
      const { ready } = await lastScreen(address, INPUT_TRIES, INPUT_MS);
      if (!ready) throw new Error(STARTING);
    },
    async read(address) {
      guard(address);
      return String(await call(["read", "--", address]));
    },
    async quiet(address) {
      answering(address);
      if (typedInto(address)) return quietKeys.quiet(address);
      await claude.alive(address);
      const clear = await quietKeys.quiet(address);
      if (clear) await claude.alive(address);
      return clear;
    },
    async keys(address, keys, { checked = false } = {}) {
      answering(address);
      if (typedInto(address)) {
        if (checked) throw new Error(answerThere(typed.nameOf(address)));
        await call(["keys", "--", address, ...keys]);
        return undefined;
      }
      if (!checked) await claude.alive(address);
      return quietKeys.press(address, keys);
    },
    async press(address, keys) {
      answering(address);
      if (!typedInto(address)) await claude.alive(address);
      return quietKeys.press(address, keys);
    },
    async typeForced(address, text, { checked = false } = {}) {
      if (typedInto(address)) throw new Error(answerThere(typed.nameOf(address)));
      answering(address);
      if (!checked) await claude.alive(address);
      return claude.force(address, cleanTyped(text));
    },
    /** @param {(...args: any[]) => any} [note] */
    async setting(address, kind, value, note = () => {}) {
      switched(address, "modelPicker", changeThere);
      free(address);
      settled(address);
      const guest = typedInto(address);
      const text = guest ? value : settingText(kind, value);
      changing.add(address);
      try {
        if (guest) return await typed.setting(address, kind, value);
        return await apply(address, kind, text, note);
      } finally {
        changing.delete(address);
      }
    },
    /** @param {(...args: any[]) => any} [note] */
    async mode(address, target, note = () => {}) {
      switched(address, "modeSwitch", changeThere);
      free(address);
      settled(address);
      changing.add(address);
      try {
        if (typedInto(address)) return await typed.mode(address, target, note);
        return { mode: await cycleMode(address, target, note) };
      } finally {
        changing.delete(address);
      }
    },
    async put(address, file) {
      guard(address);
      const path = pathOf(await call(["put", "--", address, file]));
      if (path === null) throw new Error(NO_PATH);
      return path;
    },
  };
}

async function tracked(pending, args, task, taken = (_error) => false) {
  const entry = pending.add(args);
  try {
    await task(entry);
  } catch (error) {
    const stays = error.unsent === true || taken(error);
    const settle = stays ? pending.unsent : pending.drop;
    (error.unchecked === true ? pending.unchecked : settle)(entry);
    throw error;
  }
}

const climbs = (path) => String(path).split("/").includes("..");

async function sendRefusal(guard, args, { cwd = "", own = "" } = {}) {
  if ((args.images ?? []).some(climbs)) return CLIMBING_PATH;
  const images = (args.images ?? []).filter((path) => own === "" || !path.startsWith(own));
  const mentions = mentionedPaths(args.text, cwd);
  if (mentions.length > 0 && (typeof cwd !== "string" || cwd === "")) return NO_FOLDER;
  const paths = [
    ...new Set([
      ...(args.files ?? []),
      ...images,
      ...mentions.flatMap((item) => [item.path, item.whole]),
    ]),
  ];
  const { refused } = await guard.attachable(refsOf(paths.map((path) => fileRef({ path }))));
  const blocking = refused.filter((item) => item.reason !== "missing");
  if (blocking.length === 0) return null;
  return refusedNotice(blocking.map((item) => item.notice));
}

/** @param {{ fresh?: (...args: any[]) => any, screenReason?: (...args: any[]) => any, sent?: (...args: any[]) => any, [key: string]: any }} options */
export function createDeliver({
  route,
  address,
  link,
  prompts,
  pending,
  guard,
  fresh = () => false,
  screenReason = () => null,
  sent = () => {},
  holder = null,
}) {
  const started = async () => {
    const refused = screenReason();
    if (refused !== null) throw new Error(refused);
    if (fresh()) await route.awaitInput(address);
  };
  const cleaned = (text) => route.clean?.(address, text) ?? text;
  const tidied = (args) => (args.text === undefined ? args : { ...args, text: cleaned(args.text) });
  const held = (args, context) => {
    const { ok, reason } = holder.add(args, { cwd: context?.cwd, own: context?.own });
    if (reason !== null && reason !== undefined) throw new Error(reason);
    return ok;
  };
  const waits = (context) => holder !== null && context?.queued !== true;
  const handlers = {
    send: async (raw, context) => {
      if (route.shellTrap?.(address, raw.text ?? "")) throw new Error(HIDDEN_SHELL);
      const args = tidied(raw);
      if (waits(context) && holder.holds() && held(args, context)) return undefined;
      const typed = tracked(
        pending,
        args,
        async (entry) => {
          await started();
          const recheck = async () => {
            const notice = await sendRefusal(guard, args, context);
            if (notice !== null) throw new Error(notice);
          };
          await recheck();
          const paths = [];
          for (const image of args.images ?? []) paths.push(await route.put(address, image));
          const text = cleaned(composeText(args.text ?? "", paths));
          if (paths.length > 0) pending.retext(entry, text);
          await recheck();
          sent(text);
          context?.guard?.();
          await route.send(address, text);
          if (waits(context)) holder.sent();
        },
        (error) => {
          if (waits(context) && error.code === BUSY_CODE) return false;
          return context?.occupied?.() === true;
        }
      );
      return typed.catch((error) => {
        if (waits(context) && error.code === BUSY_CODE && held(args, context)) return undefined;
        throw error;
      });
    },
    bash: (args) =>
      tracked(pending, { text: `!${args.command}` }, async () => {
        await started();
        await route.send(address, `!${args.command}`);
      }),
    interrupt: () => {
      holder?.stop();
      return route.stop(address);
    },
    prompts: () => Promise.resolve({ prompts: prompts().map((text) => ({ text, at: 0 })) }),
    model: (args, context) => route.setting(address, "model", args.model, context?.note),
    effort: (args, context) => route.setting(address, "effort", args.level, context?.note),
    mode: (args, context) => route.mode(address, args.mode, context?.note),
  };
  return (op, context) => {
    const handle = handlers[op.op];
    if (handle) return handle(op.args, context);
    if (LINKED_OPS.has(op.op))
      return link ? link.request(op.op, op.args) : Promise.reject(new Error(NO_LINK));
    return Promise.reject(new Error(UNSUPPORTED));
  };
}
