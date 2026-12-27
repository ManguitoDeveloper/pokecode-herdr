export const LOCAL_PREFIX = "local:";

function hint(action, keys, label) {
  return Object.freeze({ action, keys: Object.freeze(keys), label });
}

const local = (name, keys, label) => hint(`${LOCAL_PREFIX}${name}`, keys, label);

const NEW_TAB = hint("pokecode.tab-menu", ["⌘", "T"], "New tab");
const RAIL = hint("pokecode.sidebar", ["⌘", "B"], "Rail");
const SETTINGS = hint("app.settings", ["⌘", ","], "Settings");
const DRAWER = hint("pokecode.chat", ["⌘", "J"], "Chat");
const TERMINAL = hint("pokecode.toggle-terminal", ["⌘", "L"], "Terminal");
const USAGE = hint("pokecode.usage", ["⌘", "⇧", "U"], "Usage");
const PROGRESS = hint("pokecode.progress", ["⌘", "⇧", "K"], "Progress");
const SEND = local("send", ["⏎"], "Send");
const NEW_LINE = local("line", ["⇧", "⏎"], "New line");
const COMMANDS = local("commands", ["/"], "Commands");
const STOP = local("stop", ["esc"], "Stop");
const MOVE = local("move", ["↑", "↓"], "Move");
const PICK = local("pick", ["⏎"], "Pick");
const CLOSE = local("close", ["esc"], "Close");
const ANSWER = local("answer", ["↑"], "Answer above");
const BACK = local("back", ["esc"], "Back");
const RUN = local("run", ["⏎"], "Run");
const HISTORY = local("history", ["↑", "↓"], "History");

const table = (entries) => Object.freeze(entries);

export const HINTS = Object.freeze({
  sidebar: table([NEW_TAB, RAIL, SETTINGS]),
  chat: table([USAGE, PROGRESS, TERMINAL, DRAWER]),
  composer: table([SEND, NEW_LINE, COMMANDS, STOP]),
  terminal: table([SEND, NEW_LINE, STOP]),
  shell: table([RUN, NEW_LINE, HISTORY]),
  startmenu: table([local("select", ["⏎"], "Select"), CLOSE]),
  pathmenu: table([local("save", ["⏎"], "Use folder"), BACK]),
  usage: table([BACK, USAGE]),
  progress: table([BACK, PROGRESS]),
  agent: table([BACK]),
  radio: table([BACK]),
  ask: table([
    MOVE,
    PICK,
    local("project", ["⌘", "⏎"], "For project"),
    local("deny", ["esc"], "Deny"),
  ]),
  popup: table([MOVE, PICK, CLOSE]),
});

export function composerHints({
  working = false,
  blocked = false,
  readOnly = false,
  terminal = false,
} = {}) {
  if (readOnly) return HINTS.chat;
  const base = terminal ? HINTS.terminal : HINTS.composer;
  const stoppable = working && !blocked;
  const entries = base.filter((entry) => stoppable || entry !== STOP);
  if (blocked) entries.unshift(ANSWER);
  return table(entries);
}

export const BAND_HINTS = Object.freeze({
  spaces: table([
    hint("space.prev", ["⌘", "⌥", "["], null),
    hint("space.next", ["⌘", "⌥", "]"], null),
  ]),
  agents: table([hint("agent.prev", ["⌘", "["], null), hint("agent.next", ["⌘", "]"], null)]),
  tabs: table([hint("tab.prev", ["⌘", "⇧", "["], null), hint("tab.next", ["⌘", "⇧", "]"], null)]),
});

export function hintsFor(surface) {
  return HINTS[surface] ?? [];
}
