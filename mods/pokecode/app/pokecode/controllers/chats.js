/** @import { PokeCode } from "../pokecode.js" */
import { spaces, panes, home, notify } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import {
  freshTab,
  moveToTerminal,
  bringBack as resumeChat,
} from "../../../features/chat/utils/tabs.js";
import {
  startFolder,
  defaultTabPlan,
  isFolder,
} from "../../../features/sidebar/utils/default-space.js";
import { sessionOfTab } from "../../../features/terminal/utils/chat.js";
import { withName } from "../../../shared/lib/sessions/chat-names.js";
import { NO_LOCAL_SPACE } from "../pokecode.constants.js";
import { activeSpace } from "./active.js";
import { historyScope, defaultCwd } from "./composer-link.js";
import { apply, save, touch } from "./frame.js";
import { savedSpace } from "./menu-choice.js";
import { holdName } from "./waiting-names.js";
import { claimMove, dropMoveClaim } from "./move-claim.js";
import { reopenInTab } from "./reopen.js";
import { goToChatTab, openEngineChat, startChat } from "./open-chat.js";
import { dropIssue, raiseIssue } from "./open-issue.js";
import { elsewhereTab, runningTab } from "./reason-card.js";
import { expectTerminal } from "./terminal-once.js";

const RUNNING_IN_TAB = "This chat is running in another tab, so nothing was sent.";
const BUSY_SESSION = "This chat is busy, so nothing was sent. Try again soon.";
const NOT_MOVED =
  "This chat changed or is still working, so it did not move to a terminal. Try again.";
const ALREADY_MOVING = "This chat is already opening in a terminal.";

const refusedBusy = (error) => error.code === "busy" && !error.reason;

/** @param {PokeCode} shell */
async function wantedChat(shell, scope) {
  const space = activeSpace();
  const active = shell.active();
  const cwd =
    scope?.cwd ??
    startFolder(space, active.terminal?.cwd ?? historyScope(active).cwd, panes()) ??
    defaultCwd();
  const wanted = { cwd, space: scope?.space ?? space?.id ?? null };
  const plan = defaultTabPlan({
    args: { folder: cwd, space: wanted.space },
    saved: savedSpace(),
    spaces: spaces(),
    panes: panes(),
    home: home(),
  });
  if (plan?.kind === "tab") return { cwd: plan.args.folder, space: plan.args.space };
  if (plan?.kind === "space" && (await isFolder(exec, plan.folder)))
    return { cwd: plan.folder, newSpace: true };
  return wanted;
}

/**
 * @param {PokeCode} shell
 * @param {{ cwd?: string, space?: string | null } | null} [scope]
 */
export function newClaudeTab(shell, scope = null) {
  const space = activeSpace();
  if (space !== null && space.machine !== null) {
    const cwd = scope?.cwd ?? startFolder(space, shell.active().terminal?.cwd, panes());
    openTab(shell, freshTab({ cwd, space: space.id }));
    return;
  }
  const from = shell.active().tab;
  shell.cx.spawn(async (task) => {
    await openEngineChat(shell, { ...(await wantedChat(shell, scope)), from });
    task.notify();
  });
}

/** @param {PokeCode} shell */
export function openSession(shell, args) {
  const space = localSpace(shell);
  if (space === null) return;
  if (args.resume) {
    reopenInTab(shell, args, { space, openTab, showTab });
    return;
  }
  startChat(shell, { cwd: args.cwd ?? defaultCwd(), space: space.id, title: args.title });
}

function localSpace(shell) {
  const space = activeSpace();
  if (space !== null && space.machine === null) return space;
  fail(shell, new Error(NO_LOCAL_SPACE));
  return null;
}

/** @param {PokeCode} shell */
export function openTab(shell, args) {
  const plan = defaultTabPlan({
    args,
    saved: savedSpace(),
    spaces: spaces(),
    panes: panes(),
    home: home(),
  });
  if (plan === null) {
    showTab(shell, "tab.new", args);
    return;
  }
  if (plan.kind === "tab") {
    showTab(shell, "tab.new", plan.args);
    return;
  }
  openInFolder(shell, plan, args);
}

/** @param {PokeCode} shell */
async function openInFolder(shell, plan, args) {
  if (await isFolder(exec, plan.folder)) {
    showTab(shell, "space.new", plan.args);
    return;
  }
  showTab(shell, "tab.new", args);
}

/** @param {PokeCode} shell */
function showTab(shell, command, args) {
  if (shell.write(command, args) === false) return;
  shell.page = "chat";
  shell.ui = { ...shell.ui, open: true, page: "chat" };
  apply(shell);
}

/** @param {PokeCode} shell */
function fail(shell, error) {
  if (shell.pokecode.readOnlyHerdr === true) return;
  notify({ title: "Chat engine", body: String(error?.message ?? error), level: "error" });
}

/** @param {PokeCode} shell */
export function moveChat(shell, chip, { warned = false } = {}) {
  if (shell.closing.has(chip.chat)) return;
  const meta = shell.link.state.chats.get(chip.chat)?.meta ?? null;
  const running = runningTab(shell, meta);
  if (running !== null) {
    goToChatTab(shell, running.tab);
    return;
  }
  const card = { tab: chip.tab ?? shell.active().tab, chat: chip.chat, title: chip.title };
  if (!warned && meta?.background > 0) {
    if (chip.tab) goToChatTab(shell, chip.tab);
    raiseIssue(shell, { ...card, reason: "background" });
    return;
  }
  if (!claimMove(chip.chat)) {
    fail(shell, new Error(ALREADY_MOVING));
    return;
  }
  const space = activeSpace();
  const waiting = raiseIssue(shell, { ...card, reason: "moving" });
  shell.closing.add(chip.chat);
  moveToTerminal({
    request: (op, args) => shell.link.request(op, args),
    write: shell.write,
    chat: { chat: chip.chat, cwd: meta?.cwd, name: chip.title, space: space?.id },
  })
    .then((args) => {
      if (!args) return dropMoveClaim(chip.chat);
      expectTerminal(shell, args.name);
    })
    .catch((error) => {
      dropMoveClaim(chip.chat);
      fail(shell, refusedBusy(error) ? new Error(NOT_MOVED) : error);
    })
    .finally(() => {
      shell.closing.delete(chip.chat);
      dropIssue(shell, waiting);
    });
}

/** @param {PokeCode} shell */
export function screenCommandIssue(shell, chat, command, args) {
  const title = shell.link.state.chats.get(chat)?.meta?.title;
  raiseIssue(shell, { reason: "screen", chat, title, command, args });
}

/** @param {PokeCode} shell */
export function renameChip(shell, chip, parsed) {
  if (chip.kind === "chat") {
    const title = parsed.kind === "set" ? parsed.name : "";
    shell.link
      .request("rename", { chat: chip.chat, title })
      .catch((error) =>
        notify({ title: "Chat", body: String(error?.message ?? error), level: "error" })
      );
    return;
  }
  const session = sessionOfTab(chip.tab, panes(), shell.game.files());
  if (session === null) {
    holdName(shell, chip.tab, parsed);
    return;
  }
  shell.ui = { ...shell.ui, names: withName(shell.ui.names, session, parsed) };
  save(shell);
  touch(shell);
}

/** @param {PokeCode} shell */
export function renameChat(shell, chat) {
  const tab = shell.link.state.chats.get(chat)?.meta?.tab;
  if (tab) shell.write("tab.rename", { id: tab });
}

/** @param {PokeCode} shell */
function leaveFor(shell, tab, from) {
  if (shell.active().tab === from) goToChatTab(shell, tab);
  return new Error(RUNNING_IN_TAB);
}

/** @param {PokeCode} shell */
export async function wakeChat(shell, chat) {
  const from = shell.active().tab;
  const meta = shell.link.state.chats.get(chat)?.meta ?? null;
  const running = runningTab(shell, meta);
  if (running !== null) throw leaveFor(shell, running.tab, from);
  const cwd = meta?.cwd ?? defaultCwd();
  const request = (op, args) => shell.link.request(op, args);
  try {
    const reply = await resumeChat({ request, chat, session: meta?.session ?? null, cwd });
    if (reply === null) await request("open", { chat, cwd });
    dropMoveClaim(chat);
  } catch (error) {
    const tab = elsewhereTab(shell, error);
    if (tab !== null) throw leaveFor(shell, tab, from);
    if (refusedBusy(error)) throw new Error(BUSY_SESSION);
    throw error;
  }
}

/** @param {PokeCode} shell */
export function bringBack(shell, chat) {
  wakeChat(shell, chat).catch((error) => {
    if (error.message === RUNNING_IN_TAB || shell.link.trouble.of(chat) !== null) return;
    fail(shell, error);
  });
}
