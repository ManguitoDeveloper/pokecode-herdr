export const POLL_MS = 5000;
export const SHOWN_MS = 2 * POLL_MS;
export const COPIED_MS = 1500;
export const CONFIG_DIR = "mods/pokecode";
export const CONFIG_FILE = "pokecode.json";
export const LOOK_FILE = ".look.json";
export const CHATS_FILE = "chats.json";
export const DEFAULT_STATE_DIR = ".local/state/pokecode/pokecode";
export const LAYOUT_NAME = "pokecode";
export const LOOK_SHARED_KEY = "pokecode.look";
/** @public */
export const MODES = ["dark", "light"];
export const KRABBY = `${CONFIG_DIR}/assets/ui/krabby/krabby-36.png`;

const SESSION_ID = /^[A-Za-z0-9_-]{1,80}$/;
const SHELL_SAFE = /^[A-Za-z0-9_./~@%+=:,-]+$/;

const STATE_LABELS = Object.freeze({
  starting: "Starting",
  idle: "Idle",
  working: "Working",
  blocked: "Needs you",
  done: "Done",
  error: "Error",
  closed: "Ended",
  terminal: "Moved to a terminal",
});

const STATE_TONES = Object.freeze({
  starting: "t3",
  idle: "t3",
  working: "amber",
  blocked: "red",
  done: "blue",
  error: "red",
  closed: "t3",
  terminal: "cyan",
});

const COLOR_ROLES = Object.freeze({
  t1: "foreground",
  t2: "muted",
  t3: "dim",
  blue: "accent",
  amber: "working",
  red: "blocked",
  mint: "done",
  cyan: "accent",
  onAccent: "accent_foreground",
  band: "raised",
  hairline: "border",
  raise: "raised",
  raise2: "selected",
  hover: "hover",
  fill: "background",
});

const TABLE_KEYS = Object.freeze({ fill: "glassChat" });

function parseJson(text) {
  if (typeof text !== "string") return null;
  try {
    const value = JSON.parse(text);
    if (value && typeof value === "object") return value;
    return null;
  } catch {
    return null;
  }
}

function plainColor(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") return value.tint ?? value.blur ?? null;
  return null;
}

function shellWord(text) {
  if (SHELL_SAFE.test(text)) return text;
  return `'${text.replaceAll("'", "'\\''")}'`;
}

export function parseChats(text) {
  const chats = parseJson(text)?.chats;
  if (!chats || typeof chats !== "object" || Array.isArray(chats)) return null;
  return chats;
}

export function shownRecently(renderedAt, now) {
  return now - renderedAt < SHOWN_MS;
}

export function createChatsFeed({ read, now = Date.now }) {
  let readPath = null;
  let readAt = -Infinity;
  let text = null;
  let latest = null;
  let pending = null;

  function load(path) {
    if (pending !== null) return pending;
    if (path === readPath && now() - readAt < POLL_MS) return Promise.resolve(latest);
    pending = read(path)
      .then((next) => {
        readPath = path;
        readAt = now();
        if (next === text) return latest;
        text = next;
        latest = parseChats(next) ?? latest;
        return latest;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  }

  return { load };
}

export function parseLook(configText, lookText) {
  const config = parseJson(configText);
  const chrome = config?.look?.chrome;
  const stored = parseJson(lookText);
  const validMode = (value) => (MODES.includes(value) ? value : null);
  return {
    tables: chrome?.tokens ?? {},
    families: chrome?.fonts ?? {},
    mode: validMode(stored?.mode) ?? validMode(chrome?.mode) ?? MODES[0],
    stateDir: config?.pokecode?.stateDir ?? null,
  };
}

export function modeOf(look, live) {
  if (MODES.includes(live?.mode)) return live.mode;
  return look.mode;
}

export function paletteOf(look, mode, herdrColors) {
  const table = look.tables?.[mode] ?? {};
  const palette = {};
  for (const [name, role] of Object.entries(COLOR_ROLES)) {
    palette[name] = plainColor(table[TABLE_KEYS[name] ?? name]) ?? herdrColors[role];
  }
  return palette;
}

export function pickFont(families, voice, installed) {
  return (families?.[voice] ?? []).find((name) => installed.includes(name)) ?? null;
}

export function stateDirOf(look, home) {
  const dir = look.stateDir ?? DEFAULT_STATE_DIR;
  if (dir === "~") return home;
  if (dir.startsWith("~/")) return `${home}/${dir.slice(2)}`;
  if (dir.startsWith("/")) return dir;
  return `${home}/${dir}`;
}

export function resumeCommand(cwd, session) {
  if (!SESSION_ID.test(session ?? "")) return null;
  const command = `claude --resume ${session}`;
  if (!cwd) return command;
  return `cd ${shellWord(cwd)} && ${command}`;
}

export function placeholderOf(chats, chat) {
  if (chats === null)
    return {
      kind: "waiting",
      title: "PokeCode chat",
      state: null,
      label: "Loading",
      tone: "t3",
      session: null,
      cwd: null,
    };
  const entry = chats[chat];
  if (!entry)
    return {
      kind: "ended",
      title: "PokeCode chat",
      state: "closed",
      label: STATE_LABELS.closed,
      tone: STATE_TONES.closed,
      session: null,
      cwd: null,
    };
  const state = STATE_LABELS[entry.state] ? entry.state : "idle";
  const kind = state === "closed" ? "ended" : "live";
  return {
    kind,
    title: entry.title || "New chat",
    state,
    label: STATE_LABELS[state],
    tone: STATE_TONES[state],
    session: entry.session ?? null,
    cwd: entry.cwd ?? null,
  };
}

export function ownTabId({ entry, given, panes, focus }) {
  if (entry?.tab) return entry.tab;
  const pane = panes.find((candidate) => given?.pane && candidate.pane === given.pane);
  if (pane) return pane.tab;
  return focus?.tab ?? null;
}
