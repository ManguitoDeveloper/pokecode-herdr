import { lastSeenText } from "../../shared/utils/last-seen.js";
import { STATUS_ICONS } from "../progress/progress.model.js";
import { iconFile } from "../../shared/ui/menu.js";

export const CHAT_PAGES = ["chat", "usage", "progress", "radio"];
export const TURNS = 40;
export const ITEM_WINDOW = 40;
export const ITEM_STEP = 20;
export const HEAD_ROWS = 1;
export const FRAME_MS = 16;
export const LIGHT_ITEMS = new Set(["tool", "thinking", "shell", "command", "queued"]);
export const LIGHT_WEIGHT = 0.5;
export const TEXT_WEIGHT_CHARS = 500;
export const TEXT_WEIGHT_MAX = 2;
export const PAGE_LABELS = Object.freeze({
  chat: "Chat",
  usage: "Usage",
  progress: "Progress",
  radio: "Radio",
  agent: "Agent",
});
export const DOCKED_KINDS = ["transcript", "loading", "empty", "waiting", "unidentified", "fresh"];
export const COPY = Object.freeze({
  noChats: {
    title: "No chat in this tab",
    text: "Open Claude Code to work on this space.",
    action: "New Claude Code tab",
  },
  terminal: {
    title: "Terminal tab",
    show: "Show terminal",
    showTip: "Show terminal (⌘L)",
    back: "Show chat (⌘L)",
    undocked: "Needs the PokeCode layout to show the terminal",
  },
  newTab: {
    title: "Say something to start",
    text: "Claude Code is ready in this tab. Your first message goes straight to it.",
  },
  waiting: {
    title: "Waiting for this session",
    text: "Its transcript shows up as soon as the session has a first message. Messages you send here go straight to the terminal.",
  },
  unidentified: {
    title: "Cannot find this session",
    text: "Claude Code did not say which session runs in this terminal, so its transcript cannot be shown here. Messages you send here still go to the terminal.",
  },
  quiet: { title: "Nothing said yet", text: "Messages you send here go straight to the terminal." },
  moved: {
    title: "Moved to a terminal",
    text: "This chat continues in a terminal. Bring it back to keep chatting here.",
    action: "Bring back",
  },
  lost: {
    title: "Lost the connection to the chat engine",
    banner: "Chat disconnected — retrying",
    retry: "Retry",
  },
  notFollowing: { banner: "Not following this chat — retrying", retry: "Retry" },
  empty: {
    title: "What should we work on?",
    suggestions: [
      "Explain how this project is organised",
      "Find and fix a bug",
      "Write tests for a module",
    ],
  },
  noAgent: {
    title: "No agent selected",
    text: "Click a creature on the map to see what it is doing.",
  },
  earlier: "Load earlier",
  partial: "Some chats are not listed yet.",
  lostAnswer: {
    sent: "The chat engine restarted and this answer was lost.",
    unsent: "The chat engine restarted before your message reached Claude. Send it again.",
    again: "Put my message in the message box",
    queued: (count) =>
      count === 1
        ? "1 waiting message was dropped too. Send it again."
        : `${count} waiting messages were dropped too. Send them again.`,
  },
  start: "Start of conversation",
  fresh: (count) => `↓ ${count} new ${count === 1 ? "message" : "messages"}`,
  blocked: { label: "Blocked", text: "needs your answer", action: "Show request" },
  link: (name) => `link: ${name ?? "none"}`,
  stale: { text: (at) => lastSeenText(at), hint: "not updating" },
});
export const ELSEWHERE_TEXT = Object.freeze({
  newTab: (name) =>
    `${name} is ready in this tab. Type your first message in its terminal. If replies do not show here, PokeCode is not set up for this project.`,
  waiting: () => "Its transcript shows up as soon as the session has a first message.",
  unidentified: (name) =>
    `${name} did not say which session runs in this terminal, so its transcript cannot be shown here.`,
  quiet: () => null,
  moved: () => "This session continues in a terminal.",
});
export const HERE_TEXT = Object.freeze({
  newTab: (name) =>
    `${name} is ready in this tab. Your first message goes straight to it. If replies do not show here, PokeCode is not set up for this project.`,
  unidentified: (name) =>
    `${name} did not say which session runs in this terminal, so its transcript cannot be shown here. Messages you send here still go to the terminal.`,
});
export const UNREADABLE_TITLE = "Cannot show this chat yet";
export const CHAT_ID = "pokecode-chat";
export const ICONS = Object.freeze({
  branch: "mods/workspace-chrome/git-branch.svg",
  pin: "mods/workspace-chrome/pin.svg",
  history: "mods/workspace-chrome/clock.svg",
  terminal: "mods/workspace-chrome/terminal.svg",
  hide: "mods/workspace-chrome/panel-right.svg",
});
export const PAGE_ICONS = Object.freeze({
  chat: iconFile("chat"),
  usage: iconFile("card"),
  progress: STATUS_ICONS.running.path,
  radio: iconFile("radio"),
  terminal: iconFile("terminal"),
});
export const LINK_ICON = 16;
export const SKELETON_RANGE = [0.4, 1];
export const SKELETON_ROWS = [44, 12, 12, 30];
export const SETTLE_DELAYS = [300, 1500, 4000, 9000];
export const COPIED_MS = 1500;
export const RADIO_FOCUS_MS = 50;
export const RADIO_FOCUS_TRIES = 4;
export const SENT_HOLD_MS = 3000;
export const MEDIA_ROOT = "mods/pokecode/.cache/chat-images";
export const MEDIA_TOOL = "mods/pokecode/tools/chat/chatscan.py";
export const MEDIA_EDGE = 4;
export const ASK_INPUTS = ["reason", "note", "reply"];
export const MAX_QUESTIONS = 4;
export const ASK_GRACE_MS = 3000;
export const NOTE_MS = 20000;
export const NO_TERMINAL = "There is no terminal to answer here, open the terminal tab";
export const MAX_NOTES = 2000;
export const READING_PAD = { x: 18, y: 8 };
export const HISTORY_INSET = 12;
export const HISTORY_WIDTH = 440;
export const TAB_MENU_GAP = 2;
export const NO_HISTORY_SCOPE = Object.freeze({ cwd: null, project: null, session: null });
export const LINE_HEIGHT = 34;
export const BUTTON = { width: 28, height: 28 };
export const BUTTON_ICON = 15;
export const TILE = 20;
export const CONTEXT_PAD = 14;
export const DOT = 8;
export const CONTEXT_PILL_HEIGHT = 28;
export const END_HEIGHT = 1;
export const CARD_PAD = 24;
export const CARD_TEXT_WIDTH = 340;
export const ACTION_HEIGHT = 30;
export const SUGGESTION_WIDTH = 300;
export const FADE_IN = 1;

export const AGENT_PAGE = "agent-page";
