/** @import { PokeCode } from "../pokecode.js" */
import { spaces, panes, notify } from "herdr";
import {
  NEW_CHAT_NAME,
  bindChat,
  chatTabOf,
  closeTab,
  tabsOf,
} from "../../../features/chat/utils/tabs.js";
import { isAsleep } from "../../../features/composer/composer.model.js";
import { reasonOfError } from "../../../features/engine/utils/reasons.js";
import { SHELL_REASONS } from "../../../features/terminal/controllers/shell.js";
import { ASK_COMMAND } from "../pokecode.constants.js";
import { noop } from "../utils/noop.js";
import { activeSpace } from "./active.js";
import { defaultCwd } from "./composer-link.js";
import { apply } from "./frame.js";
import { addSpace, isUntouched } from "./new-space.js";
import { raiseIssue } from "./open-issue.js";
import { claimOpened, knownChats } from "./opened-chats.js";
import { elsewhereTab, liveTabs } from "./reason-card.js";
import { showTabChat } from "./terminal-tabs.js";

/** @typedef {{ cwd: string, space?: string | null, resume?: string, title?: string | null, newSpace?: boolean, from?: string | null, left?: Awaited<ReturnType<typeof addSpace>>["left"] }} Wanted */

const NOT_MADE = "Herdr did not make the tab";
const KEEP = () => false;

/** @param {PokeCode} shell */
export function goToChatTab(shell, tab) {
  const open = spaces().find((space) => space.tabs.some((entry) => entry.id === tab));
  if (open && !open.active) shell.write("space.select", { id: open.id });
  showTabChat(shell, tab);
}

function boundChat(shell, session) {
  const tabs = liveTabs();
  return (
    shell.link
      .summaries()
      .filter((chat) => chat.session === session && chatTabOf(chat, tabs) !== null)
      .sort((a, b) => b.updated - a.updated)[0] ?? null
  );
}

/** @param {PokeCode} shell */
async function reopenBound(shell, known, origin) {
  if (isAsleep(known)) await shell.link.request("open", { chat: known.chat, cwd: known.cwd });
  goIfStill(shell, known.tab, origin);
}

/** @param {PokeCode} shell */
function goIfStill(shell, tab, origin) {
  if (shell.active().tab === origin) goToChatTab(shell, tab);
}

/** @typedef {{ added?: Awaited<ReturnType<typeof addSpace>>, tab?: string | null }} Made */

/** @param {PokeCode} shell @param {Wanted} wanted @param {Made} made */
async function makeTab(shell, chat, wanted, made) {
  if (wanted.newSpace) {
    const focus = shell.active().tab === wanted.from;
    made.added = await addSpace(shell, wanted.cwd, focus, wanted.left);
  }
  if (wanted.newSpace && !made.added?.blank) throw new Error(NOT_MADE);
  const space = made.added?.blank?.space ?? wanted.space ?? null;
  const bound = shell.link.summaries().map((entry) => entry.tab);
  made.tab = await bindChat(
    shell.write,
    spaces,
    { chat, space, name: wanted.title || NEW_CHAT_NAME, focus: false },
    { sleep: (ms) => shell.cx.sleep(ms), bound, panes }
  );
  if (made.tab === null) throw new Error(NOT_MADE);
  await shell.link.request("bind", { chat, tab: made.tab });
  return space;
}

/** @param {PokeCode} shell @param {string} chat @param {Made} made */
function undo(shell, chat, made, close) {
  const ours = chatTabOf({ tab: made.tab }, liveTabs());
  if (ours) closeTab(shell.write, ours);
  if (close) shell.link.request("close", { chat }).catch(noop);
}

/** @param {PokeCode} shell @param {Wanted} wanted */
async function bindNew(shell, chat, wanted, settle) {
  /** @type {Made} */
  const made = {};
  let space = null;
  try {
    space = await makeTab(shell, chat, wanted, made);
  } catch (error) {
    undo(shell, chat, made, settle(false));
    if (made.added?.seen) error.leftSpace = { blank: made.added.blank?.tab, left: made.added.left };
    throw error;
  }
  settle(true);
  const blank = made.added?.blank;
  if ([wanted.from, blank?.tab].includes(shell.active().tab)) goToChatTab(shell, made.tab);
  if (blank && tabsOf(spaces(), space).length > 1 && isUntouched(blank))
    closeTab(shell.write, blank.tab);
  apply(shell);
}

/** @param {PokeCode} shell */
function bindInTurn(shell, chat, wanted, settle = KEEP) {
  shell.closing.add(chat);
  const turn = Promise.resolve(shell.binding)
    .catch(noop)
    .then(() => bindNew(shell, chat, wanted, settle))
    .finally(() => shell.closing.delete(chat));
  shell.binding = turn;
  return turn;
}

function issueReason(error) {
  if (error.code === "link_down") return "outage";
  if (error.reason) return reasonOfError(error, "open") ?? "not_opened";
  return "not_opened";
}

/** @param {PokeCode} shell @param {Wanted} wanted */
function refused(shell, error, wanted, origin) {
  shell.link.trouble.drop(null);
  const blank = error.leftSpace?.blank;
  const tab = blank && shell.active().tab === blank ? blank : origin;
  const found = elsewhereTab(shell, error);
  if (found !== null && shell.active().tab === tab) {
    goToChatTab(shell, found);
    return;
  }
  const { where, terminal, chat } = error;
  raiseIssue(shell, {
    tab,
    reason: issueReason(error),
    where,
    terminal,
    chat,
    leftSpace: Boolean(error.leftSpace),
    retry: () =>
      startChat(shell, { ...wanted, from: null, left: error.leftSpace?.left ?? wanted.left }),
  });
}

/** @param {PokeCode} shell @param {Wanted} wanted */
export async function openEngineChat(shell, wanted) {
  if (shell.write.readOnly) return;
  const origin = wanted.from ?? shell.active().tab;
  shell.openIssue = null;
  try {
    const known = wanted.resume ? boundChat(shell, wanted.resume) : null;
    if (known !== null) {
      await reopenBound(shell, known, origin);
      return;
    }
    const { cwd, resume, title } = wanted;
    const had = knownChats(shell);
    const reply = await shell.link.request("open", {
      cwd,
      ...(resume && { resume }),
      ...(title && { title }),
    });
    const settle = claimOpened(shell, reply.chat, !resume || had?.has(reply.chat) === false);
    const tab = chatTabOf(shell.link.state.chats.get(reply.chat)?.meta, liveTabs());
    if (tab === null) {
      await bindInTurn(shell, reply.chat, { ...wanted, from: origin }, settle);
      return;
    }
    settle(true);
    goIfStill(shell, tab, origin);
  } catch (error) {
    refused(shell, error, wanted, origin);
  }
}

/** @param {PokeCode} shell @param {Wanted} wanted */
export function startChat(shell, wanted) {
  shell.cx.spawn(async (task) => {
    await openEngineChat(shell, wanted);
    task.notify();
  });
}

/** @param {PokeCode} shell */
export function openUntabbed(shell, chat) {
  const origin = shell.active().tab;
  const title = shell.link.state.chats.get(chat)?.meta?.title;
  const wanted = { cwd: defaultCwd(), space: activeSpace()?.id ?? null, title, from: origin };
  shell.cx.spawn(async (task) => {
    try {
      await bindInTurn(shell, chat, wanted);
    } catch {
      raiseIssue(shell, {
        tab: origin,
        reason: "not_opened",
        retry: () => openUntabbed(shell, chat),
      });
    }
    task.notify();
  });
}

/** @param {PokeCode} shell */
function askInTerminal(shell, address) {
  const pane = panes().find((candidate) => candidate.terminal === address);
  if (pane?.program?.shell !== true) {
    notify({ title: "Terminal", body: SHELL_REASONS.notPrompt, level: "warning" });
    return;
  }
  shell.shellRoute
    .send(address, ASK_COMMAND)
    .catch((error) =>
      notify({ title: "Terminal", body: String(error?.message ?? error), level: "warning" })
    );
}

/** @param {PokeCode} shell */
export function askClaude(shell) {
  const { shell: terminal } = shell.active();
  if (!shell.dock.shown || terminal === null) return;
  const space = activeSpace();
  if (space?.machine) {
    askInTerminal(shell, terminal.address);
    return;
  }
  startChat(shell, { cwd: terminal.cwd ?? defaultCwd(), space: space?.id ?? null });
}
