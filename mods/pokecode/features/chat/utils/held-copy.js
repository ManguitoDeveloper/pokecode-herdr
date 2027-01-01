export const HELD_SHEET_LINES = 12;
export const HELD_LINE_CHARS = 48;
export const HELD_NOTE_MS = 600000;
export const HELD_MIN_LINES = 1;
export const HELD_TINY_AREA = Object.freeze({ question: 230, other: 150 });
const TITLE_CHARS = 40;
const QUOTES = /[\p{Quotation_Mark}ʺ˝″‶〃〟❝❞🙶🙷🙸״‴‷˶ˮ]/gu;

export function quotable(title) {
  const chars = [...String(title).replace(QUOTES, "'").replace(/'{2,}/g, "'")];
  if (chars.length <= TITLE_CHARS) return chars.join("");
  return `${chars.slice(0, TITLE_CHARS).join("")}…`;
}

export const HELD_TITLES = Object.freeze({
  question: "Claude asks",
  plan: "Claude's plan is ready",
});

export const HELD_TOOL_TITLES = Object.freeze({
  Bash: "Claude wants to run a command",
  Read: "Claude wants to read a file",
  Write: "Claude wants to write a file",
  Edit: "Claude wants to change a file",
  MultiEdit: "Claude wants to change a file",
  NotebookEdit: "Claude wants to change a notebook",
  WebFetch: "Claude wants to open a web address",
  WebSearch: "Claude wants to search the web",
});

export const otherToolTitle = (tool) => `Claude wants to use ${tool}`;

export const HELD_FIELD_LABELS = Object.freeze({
  content: "File content",
  old_string: "Text to remove",
  new_string: "Text to put in",
  planFilePath: "Plan file",
});

export const HELD_FLAGS = Object.freeze({
  dangerouslyDisableSandbox: "Warning: this runs outside the sandbox",
  run_in_background: "Warning: this keeps running in the background",
});

export const HELD_COPY = Object.freeze({
  says: "Claude says:",
  nothing: "No details were sent.",
  allow: "Allow once",
  small: "Too small to read here.",
  refuse: "Deny",
  keepPlanning: "Keep planning",
  approve: "Approve",
  accept: "Approve and accept edits",
  unread: "read to the end first",
  unreadPage: (position) => `${position}. Read to the end first`,
  terminal: "Show terminal",
  more: (count) => `Next lines (${count} left)`,
  restart: "Back to the first lines",
  previous: "Previous lines",
  position: (from, to, total) => `Lines ${from} to ${to} of ${total}`,
  claims: (tab, session) => `Says it comes from session ${session}, tab “${tab}”.`,
  session: (session) => `Says it is session ${session}.`,
  matched: (tab) => `Shown on tab “${tab}” because of what it says.`,
  folder: (folder) => `Folder of this tab: ${folder}`,
});

export const HELD_ENDED = Object.freeze({
  closed: "The chat panel was closed, so the terminal is asking now.",
  away: "Herdr was not in front, so the terminal is asking now.",
  shown: "The question is in the terminal now.",
  timeout: "The question waited too long, so the terminal is asking now.",
  gone: "Claude stopped waiting. Check the terminal.",
  withdrawn: "This question was answered or dropped in the terminal.",
  stopping: "The chat engine stopped, so the terminal is asking now.",
  lost: "Lost the chat engine, so the terminal is asking now.",
  outside: "Answered in another window.",
  unknown: "This question is no longer waiting.",
});

export const HELD_LATE = Object.freeze({
  answered: "Your answer was not used: this was already answered in another window.",
  other: (line) => `Your answer was not used. ${line}`,
  failed: "Could not confirm that your answer was sent. Try again.",
});

export const HELD_EXTRA_LABELS = Object.freeze({
  blockedPath: "Blocked path",
  decisionReason: "Why it asks",
  description: "Claude says",
});

export const HELD_LINE_ACTIONS = Object.freeze({
  keep: "Put my text in the message box",
  dismiss: "Dismiss",
});
