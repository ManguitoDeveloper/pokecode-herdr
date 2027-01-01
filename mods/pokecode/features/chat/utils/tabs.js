import { DEFAULT_ID, harnessOf } from "../../../shared/lib/harness/harness.js";

export const CHAT_MOD = "pokecode-tab";
export const NEW_CHAT_NAME = "New chat";
export const BIND_WAIT_MS = 2000;
export const BIND_POLL_MS = 100;
const CLAUDE_BINARY = "claude";
export const CLAUDE_TAB_NAME = "Claude Code";

const SHELL_SAFE = /^[A-Za-z0-9_./~@%+=:,-]+$/;
const ENDED_STATES = new Set(["closed"]);

function chatList(chats) {
  if (Array.isArray(chats)) return chats;
  return Object.entries(chats ?? {}).map(([chat, entry]) => ({ chat, ...entry }));
}

function isBound(entry) {
  return Boolean(entry.tab) && !ENDED_STATES.has(entry.state);
}

export function tabsOf(spaces, space = null) {
  const id = space?.id ?? space;
  const owner = spaces.find((candidate) => (id ? candidate.id === id : candidate.active));
  if (!owner) return [];
  return [...owner.tabs].sort((a, b) => a.index - b.index);
}

export function tabEntries(spaces, panes) {
  const mods = new Map();
  for (const pane of panes) {
    const mod = pane.mod ?? null;
    if (!mods.has(pane.tab)) mods.set(pane.tab, mod);
    if (mods.get(pane.tab) !== mod) mods.set(pane.tab, null);
  }
  return spaces.flatMap((space) =>
    space.tabs.map((tab) => ({
      id: tab.id,
      space: space.id,
      index: tab.index,
      name: tab.name,
      named: tab.named,
      mod: mods.get(tab.id) ?? null,
    }))
  );
}

export function chatTabOf(chat, tabs) {
  const found = tabs.find((tab) => tab.id === chat?.tab && tab.mod === CHAT_MOD);
  return found?.id ?? null;
}

export function reconcileChats(chats, tabs) {
  if (tabs.length === 0) return { archived: [], orphans: [] };
  const live = new Set(tabs.map((tab) => tab.id));
  const list = chatList(chats);
  const archived = list
    .filter((entry) => isBound(entry) && !live.has(entry.tab))
    .map((entry) => entry.chat);
  const owned = new Set(list.filter(isBound).map((entry) => entry.tab));
  const orphans = tabs
    .filter((tab) => tab.mod === CHAT_MOD && !owned.has(tab.id))
    .map((tab) => tab.id);
  return { archived, orphans };
}

export function syncTitles(chats, tabs, applied = new Map()) {
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  const renames = [];
  const adopted = [];
  for (const entry of chatList(chats)) {
    const tab = byId.get(entry.tab);
    const title = typeof entry.title === "string" ? entry.title.trim() : "";
    if (!tab || !isBound(entry) || entry.titleBy !== "auto" || title === "" || tab.name === title)
      continue;
    const last = applied.get(tab.id);
    if (tab.named && last !== undefined && tab.name !== last)
      adopted.push({ chat: entry.chat, title: tab.name });
    else renames.push({ tab: tab.id, name: title });
  }
  return { renames, adopted };
}

export function herdrWriter(run, readOnly = false) {
  const write = (name, args) => {
    if (readOnly === true) return false;
    run(name, args);
    return true;
  };
  write.readOnly = readOnly === true;
  return write;
}

export function renameTab(write, id, name) {
  return write("tab.rename", { id, name });
}

export function selectTab(write, id) {
  return write("tab.select", { id });
}

export function closeTab(write, id) {
  return write("tab.close", { id });
}

function newChatTab(spaces, panes, space, known, name) {
  const mods = new Map(tabEntries(spaces, panes).map((entry) => [entry.id, entry.mod]));
  const made = tabsOf(spaces, space).filter(
    (tab) => !known.has(tab.id) && tab.name === name && mods.get(tab.id) === CHAT_MOD
  );
  return made[made.length - 1] ?? null;
}

export async function bindChat(run, spaces, chat, deps = {}) {
  const name = chat.name ?? NEW_CHAT_NAME;
  const before = tabsOf(spaces(), chat.space);
  const known = new Set([...before.map((tab) => tab.id), ...(deps.bound ?? [])]);
  const args = { name, mod: CHAT_MOD, props: { chat: chat.chat }, focus: chat.focus ?? true };
  if (chat.space) args.space = chat.space;
  if (run("tab.new", args) === false) return null;
  for (let waited = 0; ; waited += BIND_POLL_MS) {
    const found = newChatTab(spaces(), deps.panes?.() ?? [], chat.space, known, name);
    if (found) return found.id;
    if (waited >= BIND_WAIT_MS || !deps.sleep) return null;
    await deps.sleep(BIND_POLL_MS);
  }
}

function shellWord(text) {
  if (SHELL_SAFE.test(text)) return text;
  return `'${text.replaceAll("'", "'\\''")}'`;
}

export function resumeArgv(session, binary, harness = DEFAULT_ID) {
  const { resume, run } = harnessOf(harness);
  if (resume === null || typeof session !== "string" || !resume.id.test(session)) return null;
  return [binary ?? run[0], resume.flag, session];
}

export function resumeCommand(cwd, session, binary) {
  const argv = resumeArgv(session, binary);
  if (!argv) return null;
  const command = argv.map(shellWord).join(" ");
  if (!cwd) return command;
  return `cd ${shellWord(cwd)} && ${command}`;
}

export function terminalTab({ argv, name, cwd, space }) {
  const args = { focus: true };
  if (name) args.name = name;
  if (argv) args.argv = argv;
  if (cwd) args.folder = cwd;
  if (space) args.space = space;
  return args;
}

export function handoffTab({ session, cwd, name, space, harness = undefined }, binary) {
  const argv = resumeArgv(session, binary, harness);
  if (!argv) return null;
  return terminalTab({ argv, name: name ?? NEW_CHAT_NAME, cwd, space });
}

export function freshTab({ cwd, space }, binary = CLAUDE_BINARY) {
  return terminalTab({ argv: [binary], name: CLAUDE_TAB_NAME, cwd, space });
}

async function releasedTab(request, chat) {
  try {
    const reply = await request("release", { chat: chat.chat });
    return handoffTab({
      session: reply?.session,
      cwd: reply?.cwd ?? chat.cwd,
      name: chat.name,
      space: chat.space,
    });
  } catch (error) {
    if (error.code !== "bad_args") throw error;
    await request("close", { chat: chat.chat });
    return freshTab({ cwd: chat.cwd, space: chat.space });
  }
}

export async function moveToTerminal({ request, write, chat }) {
  if (write.readOnly) return null;
  const args = await releasedTab(request, chat);
  if (!args) return null;
  if (write("tab.new", args) === false) return null;
  return args;
}

export async function bringBack({ request, chat, session, cwd }) {
  if (!resumeArgv(session)) return null;
  return request("open", { chat, cwd, resume: session });
}
