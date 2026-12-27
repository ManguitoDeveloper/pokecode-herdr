/** @import { PokeCode } from "../pokecode.js" */
import { spaces, panes, home, notify } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import {
  freshTab,
  NEW_CHAT_NAME,
  bindChat,
  handoffTab,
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
import { reopenInTab } from "./reopen.js";

/** @param {PokeCode} shell */
export function newClaudeTab(shell) {
  const space = activeSpace();
  openTab(
    shell,
    freshTab({
      cwd: startFolder(space, historyScope(shell.active()).cwd, panes()),
      space: space?.id ?? null,
    })
  );
}

/** @param {PokeCode} shell */
export function openSession(shell, args) {
  if (args.resume && args.harness) {
    const space = localSpace(shell);
    if (space !== null) reopenInTab(shell, args, { space, openTab, showTab });
    return;
  }
  if (args.resume) {
    resumeInTab(shell, args);
    return;
  }
  shell.cx.spawn(async (task) => {
    const space = activeSpace();
    if (space === null || space.machine !== null) {
      fail(shell, new Error(NO_LOCAL_SPACE));
      return;
    }
    const cwd = args.cwd ?? defaultCwd();
    const title = args.title ?? NEW_CHAT_NAME;
    try {
      const reply = await shell.link.request("open", {
        cwd,
        ...(args.title ? { title: args.title } : {}),
      });
      const bound = shell.link.summaries().map((chat) => chat.tab);
      const tab = await bindChat(
        shell.write,
        spaces,
        { chat: reply.chat, space: space.id, name: title },
        { sleep: (ms) => shell.cx.sleep(ms), bound }
      );
      if (tab !== null) await shell.link.request("bind", { chat: reply.chat, tab });
      shell.page = "chat";
      shell.ui = { ...shell.ui, open: true, page: "chat" };
      apply(shell);
    } catch (error) {
      fail(shell, error);
    }
    task.notify();
  });
}

/** @param {PokeCode} shell */
function resumeInTab(shell, args) {
  const space = activeSpace();
  if (space === null || space.machine !== null) {
    fail(shell, new Error(NO_LOCAL_SPACE));
    return;
  }
  const tab = handoffTab({
    session: args.resume,
    cwd: args.cwd ?? defaultCwd(),
    name: args.title ?? NEW_CHAT_NAME,
    space: space.id,
  });
  if (tab === null) return;
  openTab(shell, tab);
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
export function moveChat(shell, chip) {
  const meta = shell.link.state.chats.get(chip.chat)?.meta ?? null;
  const space = activeSpace();
  moveToTerminal({
    request: (op, args) => shell.link.request(op, args),
    write: shell.write,
    chat: { chat: chip.chat, cwd: meta?.cwd, name: chip.title, space: space?.id },
  }).catch((error) => fail(shell, error));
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
export function bringBack(shell, chat) {
  const meta = shell.link.state.chats.get(chat)?.meta ?? null;
  const cwd = meta?.cwd ?? defaultCwd();
  const request = (op, args) => shell.link.request(op, args);
  resumeChat({ request, chat, session: meta?.session ?? null, cwd })
    .then((reply) => {
      if (reply === null) return request("open", { chat, cwd });
      return reply;
    })
    .catch((error) => fail(shell, error));
}
