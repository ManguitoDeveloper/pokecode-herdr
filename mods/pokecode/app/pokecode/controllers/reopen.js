/** @import { PokeCode } from "../pokecode.js" */
import { spaces, panes, notify, home } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import { handoffTab, resumeArgv } from "../../../features/chat/utils/tabs.js";
import { shortPath } from "../../../features/chat/utils/display-text.js";
import { isFolder } from "../../../features/sidebar/utils/default-space.js";
import { capName } from "../../../shared/lib/sessions/chat-names.js";
import { foldersOf, openTabOf } from "../../../shared/lib/sessions/open-chats.js";
import { DEFAULT_ID, harnessOf } from "../../../shared/lib/harness/harness.js";
import { stripHidden } from "../../../shared/utils/file-names.js";
import { defaultCwd } from "./composer-link.js";
import { openEngineChat } from "./open-chat.js";

const reopening = new Set();

/** @typedef {{ resume: string, harness?: string, title?: string | null, cwd?: string | null }} ReopenArgs */
/** @typedef {(shell: PokeCode, command: string, args: { id: string }) => void} ShowTab */
/** @typedef {(shell: PokeCode, args: object) => void} OpenTab */

/**
 * @param {PokeCode} shell
 * @param {ReopenArgs} args
 * @param {{ space: { id: string }, openTab: OpenTab, showTab: ShowTab }} tabs
 */
export function reopenInTab(shell, args, tabs) {
  const { resume: session, harness = DEFAULT_ID } = args;
  if (resumeArgv(session, undefined, harness) === null) return;
  const open = openTabOf({
    session,
    harness,
    resolved: shell.sticky,
    intents: shell.intents,
    spaces: spaces(),
    panes: panes(),
    now: Date.now(),
  });
  if (open !== null) {
    goToTab(shell, open, tabs);
    return;
  }
  if (reopening.has(session)) return;
  reopening.add(session);
  shell.cx.spawn(async (task) => {
    try {
      const start = harness === DEFAULT_ID ? reopenInEngine : startReopened;
      await start(shell, args, tabs);
    } finally {
      reopening.delete(session);
    }
    task.notify();
  });
}

const shownFolder = (path) => shortPath(stripHidden(path), { home: home() });

function tell(shell, title, body) {
  if (shell.pokecode.readOnlyHerdr === true) return;
  notify({ title, body, level: "info" });
}

async function firstFolder(paths) {
  for (const path of paths) if (await isFolder(exec, path)) return path;
  return null;
}

const gone = (folder) => `Not opened: ${shownFolder(folder)} is not there any more.`;

const titleOf = (args) => capName(stripHidden(args.title).trim());

/**
 * @param {PokeCode} shell
 * @param {ReopenArgs} args
 * @param {{ space: { id: string } }} tabs
 */
async function reopenInEngine(shell, args, { space }) {
  const cwd = args.cwd ?? defaultCwd();
  const from = shell.active().tab;
  if (!(await isFolder(exec, cwd))) {
    tell(shell, harnessOf(DEFAULT_ID).name, gone(cwd));
    return;
  }
  const wanted = { cwd, space: space.id, resume: args.resume, title: titleOf(args), from };
  await openEngineChat(shell, wanted);
}

/**
 * @param {PokeCode} shell
 * @param {ReopenArgs} args
 * @param {{ space: { id: string }, openTab: OpenTab }} tabs
 */
async function startReopened(shell, args, { space, openTab }) {
  const { resume: session, harness } = args;
  const stored = foldersOf({ session, harness, records: shell.game.records() });
  const own = await firstFolder(stored);
  const known = own !== null;
  const folder = own ?? args.cwd ?? defaultCwd();
  const { name } = harnessOf(harness);
  if (!known && !(await isFolder(exec, folder))) {
    tell(shell, name, gone(folder));
    return;
  }
  const title = titleOf(args);
  const tab = handoffTab({
    session,
    harness,
    cwd: folder,
    name: title || name,
    space: space.id,
  });
  openTab(shell, tab);
  if (known) return;
  tell(
    shell,
    name,
    `Opened in ${shownFolder(folder)}. PokeCode doesn't know this chat's own folder.`
  );
}

/**
 * @param {PokeCode} shell
 * @param {{ pending?: boolean, tab?: string, space?: string }} open
 * @param {{ space: { id: string }, showTab: ShowTab }} tabs
 */
function goToTab(shell, open, { space, showTab }) {
  if (open.pending) return;
  if (open.space !== space.id && shell.write("space.select", { id: open.space }) === false) return;
  showTab(shell, "tab.select", { id: open.tab });
}
