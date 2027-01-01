/** @import { PokeCode } from "../pokecode.js" */
import { run, spaces, panes } from "herdr";
import { exec, hc } from "../../../shared/lib/io/commands.js";
import { herdrWriter } from "../../../features/chat/utils/tabs.js";
import { newIntent } from "../../../shared/lib/sessions/claude-tabs.js";
import { createTerminalRoute } from "../../../features/terminal/controllers/send.js";
import {
  herdrGuestScreenSaver,
  herdrScreenSaver,
} from "../../../features/terminal/controllers/screen-log.js";
import { DEFAULT_ID, capable, harnessOf } from "../../../shared/lib/harness/harness.js";
import { isClaudePane } from "../../../features/terminal/utils/chat.js";
import { TRUST_TAB, SIGN_IN_TAB } from "../pokecode.model.js";
import { noop } from "../utils/noop.js";
import { touch } from "./frame.js";
import { guestAt } from "./guest.js";
import { expectTerminal } from "./terminal-once.js";

const OPENS_TAB = new Set(["tab.new", "space.new"]);

/** @param {PokeCode} shell */
export function makeWrite(shell, readOnly) {
  const base = herdrWriter(run, readOnly);
  const write = (name, args) => {
    const intent = OPENS_TAB.has(name)
      ? newIntent({
          args,
          spaces: knownSpaces(shell),
          now: Date.now(),
          newSpace: name === "space.new",
        })
      : null;
    const written = base(name, args);
    if (written !== false && intent !== null) shell.intents = [...shell.intents, intent];
    return written;
  };
  write.readOnly = base.readOnly;
  return write;
}

/** @param {PokeCode} shell */
export function makeRoute(shell, readOnly) {
  return createTerminalRoute({
    hc,
    hcWithin: (args, ms) => exec("hc", args, { timeout: ms }),
    readOnly,
    sleep: (ms) => shell.cx.sleep(ms),
    isLive: (address) => isLiveTerminal(shell, address),
    isStarting: (address) => isStartingTerminal(shell, address),
    harnessAt: (address) => harnessIdAt(shell, address),
    isAnswering: (address) => shell.typedAnswerer.busy(address),
    saveScreen: herdrScreenSaver,
    saveGuestScreen: herdrGuestScreenSaver,
  });
}

/** @param {PokeCode} shell */
export function probeEffort(shell, cwd) {
  if (shell.effortProbed || !shell.link || !cwd) return;
  shell.effortProbed = true;
  shell.link
    .request("commands", { cwd })
    .then((reply) => {
      shell.effortCommand = (reply?.commands ?? []).some((command) => command.name === "effort");
      touch(shell);
    })
    .catch(noop);
}

/** @param {PokeCode} shell */
export function probeHc(shell, address) {
  shell.probing = true;
  shell.probedFor = address;
  hc(["-V"])
    .then((result) => result.code === 0)
    .catch(() => false)
    .then((ready) => {
      shell.hcReady = ready;
      shell.route.setAvailable(ready);
      shell.probing = false;
      shell.hcAnswered = true;
      touch(shell);
    });
}

/** @param {PokeCode} shell */
export function knownSpaces(shell) {
  const listed = spaces();
  if (listed.length > 0) return listed;
  return shell.seenSpaces;
}

/** @param {PokeCode} shell */
export function isFreshTerminal(shell, address) {
  return [...shell.sticky.values()].some(
    (entry) => entry.identity.address === address && entry.identity.session === null
  );
}

/** @param {PokeCode} shell */
export function isStartingTerminal(shell, address) {
  const pane = panes().find((candidate) => candidate.terminal === address);
  return !pane?.program?.key && isFreshTerminal(shell, address);
}

/** @param {PokeCode} shell */
export function isClaudeTerminal(shell, address) {
  const pane = panes().find((candidate) => candidate.terminal === address);
  if (pane === undefined || guestAt(shell, address, "engineChat") !== null) return false;
  return isClaudePane(pane) || isFreshTerminal(shell, address);
}

export const identityAt = (shell, address) =>
  [...shell.sticky.values()].find((entry) => entry.identity.address === address)?.identity;

/** @param {PokeCode} shell */
export function harnessIdAt(shell, address) {
  const identity = identityAt(shell, address);
  if (identity !== undefined) return identity.harness ?? DEFAULT_ID;
  return guestAt(shell, address, "engineChat")?.id ?? DEFAULT_ID;
}

/** @param {PokeCode} shell */
export function isLiveTerminal(shell, address) {
  const id = harnessIdAt(shell, address);
  const harness = harnessOf(id);
  if (capable(harness, "engineChat")) return isClaudeTerminal(shell, address);
  const key = panes().find((candidate) => candidate.terminal === address)?.program?.key;
  return (
    capable(harness, "compose") &&
    harness.programKeys.includes(key) &&
    identityAt(shell, address)?.harness === id
  );
}

/** @param {PokeCode} shell */
export function retryLink(shell) {
  shell.link.restart();
  shell.link.tails.retry();
}

/** @param {PokeCode} shell */
export function trustFolder(shell) {
  const folder = shell.active().meta?.cwd;
  const target = { name: TRUST_TAB.name, argv: [...TRUST_TAB.argv], focus: true };
  if (shell.write("tab.new", folder ? { ...target, folder } : target) !== false)
    expectTerminal(shell, target.name);
}

/** @param {PokeCode} shell */
export function signIn(shell) {
  const target = { name: SIGN_IN_TAB.name, argv: [...SIGN_IN_TAB.argv], focus: true };
  if (shell.write("tab.new", target) !== false) expectTerminal(shell, target.name);
}

/** @param {PokeCode} shell */
export function dismissEngine(shell) {
  shell.link.state.notice = null;
  const { chat } = shell.active();
  shell.link.trouble.drop(chat);
  if (chat !== null) shell.link.dismiss(chat);
}
