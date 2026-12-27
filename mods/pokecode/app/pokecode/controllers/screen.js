/** @import { PokeCode } from "../pokecode.js" */
import { window, panes, notify } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import { STATES } from "../../../features/terminal/utils/screen-state.js";
import { faceKey } from "../../../features/terminal/utils/face.js";
import { FLIP } from "../../../features/terminal/controllers/screen-flip.js";
import {
  metaDue,
  REASONS,
  META_BYTES,
  sessionMetaOf,
  mergeSession,
  notRunning,
} from "../../../features/terminal/utils/chat.js";
import { readerOf } from "../../../features/terminal/utils/reader/reader.registry.js";
import { DEFAULT_ID, harnessOf } from "../../../shared/lib/harness/harness.js";
import { noop } from "../utils/noop.js";
import { touch } from "./frame.js";
import { prunePending } from "./composer-link.js";
import { guestAt, guestReason } from "./guest.js";
import { harnessIdAt } from "./engine-link.js";

const META_TIMEOUT_MS = 5000;
const GONE_AFTER_MS = 3000;

/** @param {PokeCode} shell */
function screenWanted(shell, address) {
  return (
    shell.ui.open &&
    shell.page === "chat" &&
    window().active === true &&
    shell.route.reason(address) === null &&
    guestAt(shell, address) === null
  );
}

/** @param {PokeCode} shell */
export function syncScreenWatch(shell, address) {
  if (!screenWanted(shell, address)) {
    stopScreenWatch(shell);
    return;
  }
  if (shell.watched !== null && shell.watched !== address) forgetScreen(shell, shell.watched);
  shell.watched = address;
  shell.screenWatch.start({ address, lines: 0 });
}

/** @param {PokeCode} shell */
export function stopScreenWatch(shell) {
  shell.screenWatch.stop();
  if (shell.watched === null) return;
  forgetScreen(shell, shell.watched);
  shell.watched = null;
}

/** @param {PokeCode} shell */
export function screenReason(shell, address) {
  const read = shell.screenStates.get(address);
  if (read?.state !== STATES.dialog) return null;
  return readerOf(harnessIdAt(shell, address)).copy.dialog(read.dialog);
}

/** @param {PokeCode} shell */
export function composerReason(shell, address) {
  const guest = guestAt(shell, address);
  if (guest !== null) return guestReason(guest);
  const reason = shell.route.reason(address);
  if (reason === REASONS.noHc && !shell.hcAnswered) return null;
  return patient(shell, address, reason) ?? screenReason(shell, address);
}

const seenTabs = new WeakMap();

/** @param {PokeCode} shell */
function patient(shell, address, reason) {
  const harness = harnessIdAt(shell, address);
  const tabs = seenTabs.get(shell) ?? new Map();
  seenTabs.set(shell, tabs);
  const tab = tabs.get(address) ?? { at: Date.now(), ran: false };
  tabs.set(address, tab);
  if (reason === null) tab.ran = true;
  if (reason !== notRunning(harnessOf(harness).name)) return reason;
  if (tab.ran || Date.now() - tab.at >= GONE_AFTER_MS) return reason;
  return readerOf(harness).copy.starting;
}

/** @param {PokeCode} shell */
export function adoptScreen(shell, address, text) {
  if (text === null) {
    forgetScreen(shell, address);
    return;
  }
  const harness = harnessIdAt(shell, address);
  const own = harness === DEFAULT_ID;
  const reader = readerOf(harness);
  const read = reader.readScreen(text);
  const face = reader.faceOf(text);
  const boxed = read.state === STATES.input || read.state === STATES.working;
  adoptSeenFace(shell, faceKey(address), { face, own, boxed });
  adoptLimit(shell, address, read.limit);
  if (!dialogSettled(shell, address, read)) return;
  const before = shell.screenStates.get(address) ?? null;
  shell.screenStates.set(address, read);
  if (own && shell.suggestions.observe(address, read)) touch(shell);
  adoptPrompt(shell, address, read.prompt, read.state);
  applyFlip(shell, address, read.state);
  if (before?.key !== read.key) touch(shell);
}

/** @param {PokeCode} shell */
function adoptSeenFace(shell, key, { face, own, boxed }) {
  if (own) {
    adoptFace(shell, key, face);
    return;
  }
  const modeLost = boxed && face.mode === null;
  const stale = modeLost && shell.sessions.has(key);
  if (face.modelName === null && face.mode === null && !stale) return;
  const seen = Object.fromEntries(Object.entries(face).filter(([, value]) => value !== null));
  const merged = { ...face, ...shell.sessions.get(key), ...seen };
  adoptFace(shell, key, modeLost ? { ...merged, mode: null } : merged);
}

/** @param {PokeCode} shell */
function adoptLimit(shell, address, limit) {
  const before = shell.screenLimits.get(address) ?? null;
  if (limit === null) {
    if (shell.screenLimits.delete(address)) touch(shell);
    return;
  }
  if (
    before !== null &&
    ["pct", "window", "resetsText"].every((field) => before[field] === limit[field])
  )
    return;
  shell.screenLimits.set(address, { ...limit, at: Date.now() });
  touch(shell);
}

/** @param {PokeCode} shell */
function dialogSettled(shell, address, read) {
  if (read.state !== STATES.dialog) {
    shell.dialogTitles.delete(address);
    return true;
  }
  const settled = shell.dialogTitles.get(address) === read.dialog.title;
  shell.dialogTitles.set(address, read.dialog.title);
  return settled;
}

/** @param {PokeCode} shell */
function applyFlip(shell, address, state) {
  if (shell.active().terminal?.address !== address) return;
  const action = shell.flip.observe(address, state);
  const tab = tabOfTerminal(address);
  if (tab === null) return;
  if (action === FLIP.show) shell.showTerminal(tab, { auto: true });
  if (action === FLIP.hide && shell.isTerminalAuto(tab)) shell.showTabChat(tab);
}

function tabOfTerminal(address) {
  return panes().find((pane) => pane.terminal === address)?.tab ?? null;
}

/** @param {PokeCode} shell */
export function sinceHuman(shell, address) {
  const at = shell.humanAt.get(address);
  if (at === undefined) return null;
  return Date.now() - at;
}

/** @param {PokeCode} shell */
function answeredByHand(shell, address, before) {
  if (before === null) return false;
  if (harnessIdAt(shell, address) === DEFAULT_ID) return false;
  return !shell.typedAnswerer.pressed(address, before.key);
}

/** @param {PokeCode} shell */
export function adoptPrompt(shell, address, prompt, state = null) {
  observeAnswers(shell, address, prompt, state);
  const before = shell.screens.get(address) ?? null;
  if (before !== null && prompt !== null && before.key === prompt.key && before.raw !== prompt.raw)
    shell.humanAt.set(address, Date.now());
  if (before?.key === prompt?.key) {
    if (prompt !== null) shell.screens.set(address, prompt);
    return;
  }
  shell.humanAt.delete(address);
  if (answeredByHand(shell, address, before)) shell.humanAt.set(address, Date.now());
  if (prompt === null) shell.screens.delete(address);
  if (prompt !== null) shell.screens.set(address, prompt);
  touch(shell);
}

/** @param {PokeCode} shell */
function forgetScreen(shell, address) {
  observeAnswers(shell, address, null, null);
  shell.humanAt.delete(address);
  shell.dialogTitles.delete(address);
  const dropped = shell.screens.delete(address);
  const limited = shell.screenLimits.delete(address);
  const suggested = shell.suggestions.of(address) !== null;
  shell.suggestions.forget(address);
  if (shell.screenStates.delete(address) || dropped || limited || suggested) touch(shell);
}

/** @param {PokeCode} shell */
function observeAnswers(shell, address, prompt, state) {
  shell.answerer.observe(address, prompt);
  shell.typedAnswerer.observe(address, prompt, state);
}

/** @param {PokeCode} shell */
export async function terminalAnswer(shell, args) {
  const own = harnessIdAt(shell, args.address) === DEFAULT_ID;
  const answerer = own ? shell.answerer : shell.typedAnswerer;
  const outcome = await answerer.answer(args);
  if (!outcome.ok && outcome.code !== "busy" && outcome.code !== "duplicate")
    notify({ title: "Terminal answer", body: outcome.message, level: "warning" });
  if (outcome.warn !== null)
    notify({ title: "Terminal answer", body: outcome.warn, level: "error" });
  shell.screenWatch.poke();
  return outcome;
}

/** @param {PokeCode} shell */
export function adoptFace(shell, key, face) {
  const before = shell.sessions.get(key);
  shell.sessions.set(key, { ...face, at: Date.now() });
  if (
    before === undefined ||
    ["modelName", "effort", "mode"].some((field) => before[field] !== face[field])
  )
    touch(shell);
}

/** @param {PokeCode} shell */
function refreshSession(shell, terminal) {
  const path = terminal.ref?.transcript ?? null;
  const guest = terminal.ref?.harness ?? terminal.identity?.harness;
  if (path === null || guest || shell.sessionBusy) return;
  if (!metaDue(shell.sessions.get(path), Date.now())) return;
  shell.sessionBusy = true;
  exec("/usr/bin/tail", ["-c", String(META_BYTES), path], { timeout: META_TIMEOUT_MS })
    .then((result) => {
      const found = result.code === 0 ? sessionMetaOf(result.stdout) : {};
      shell.sessions.set(path, {
        ...mergeSession(shell.sessions.get(path), found),
        at: Date.now(),
      });
      touch(shell);
    })
    .catch(noop)
    .finally(() => {
      shell.sessionBusy = false;
    });
}

/** @param {PokeCode} shell */
export function refreshTerminal(shell) {
  const { terminal } = shell.active();
  if (terminal === null) {
    stopScreenWatch(shell);
    return;
  }
  prunePending(shell, terminal);
  if (shell.clock.shown()) refreshSession(shell, terminal);
  syncScreenWatch(shell, terminal.address);
}
