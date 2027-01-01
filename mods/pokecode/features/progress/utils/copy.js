import { NO_LINK } from "../../../shared/lib/harness/chat-list.js";

export const SECTIONS = Object.freeze({
  running: "Running now",
  tasks: "Session tasks",
  yourCall: "Your call",
});
export const COLUMNS = Object.freeze({
  step: { number: "#", title: "Step", status: "Status" },
  task: { title: "Task", status: "Status" },
  call: { number: "#", title: "Decision", status: "Default if you say nothing" },
});
export const MESSAGES = Object.freeze({
  noChat: { title: "No chat in this tab", text: "Open a chat tab to see its progress." },
  loading: { title: "Looking for this chat's work", text: "One moment." },
  none: {
    title: "Nothing to show yet",
    text: "A plan or checklist shows here once this chat has one.",
  },
  fresh: {
    title: "New chat",
    text: "Send a message to start. A plan, checklist or task list shows here once the chat has one.",
  },
  unplanned: {
    title: "No plan in this chat yet",
    text: "A plan, checklist or task list shows here once the chat has one.",
  },
  noEngine: `${NO_LINK}.`,
  recent: "Or pick a recent plan to view",
  show: (topic) => `Show the plan ${topic}`,
  picked: (topic) => `Picked by you: ${topic}`,
  undo: "Undo",
  undoPick: (topic) => `Undo picking ${topic}`,
  silent: "May be out of date",
  missing: "Can't find the plan or checklist file. It may have moved.",
  unsaved: "Can't save your choice. Try again.",
  next: "Next:",
  empty: "Nothing here yet",
  doneCollapsed: (name, count) => `${name}: ${count} done`,
});

export const SILENT_FIXES = Object.freeze({
  kit: "Send this chat a message. Still see this? Ask the chat to run mca doctor.",
  setup:
    "Send this chat a message. Still see this? Open INSTALL.md in your pokecode-herdr folder and follow Way A.",
  antigravity:
    "Send this chat a message. Still see this? Open INSTALL.md in your pokecode-herdr folder and follow the Antigravity section.",
});

export const DONE_LIMIT = 30;
