import { createHash } from "node:crypto";
import { cutLines } from "../../pokecode-cues.mjs";
import { changePointer } from "./pointer.mjs";
import { redact } from "./redact.mjs";
import { short } from "./text.mjs";

const TASKS_MAX = 50;
const FINGERPRINT_CHARS = 12;
const DELETED = "deleted";
const TASK_SUBJECT_MAX = 140;
const PLAIN_ID = /^[\w.:-]{1,80}$/;
const NEXT_MAX_CHARS = 240;
const NEXT_TAIL_CHARS = 20_000;
const NEXT_LINE = /^[\s*_>]*Next:(.*)/;
const NEXT_LEAD = /^[\s*_]+/;
const TASK_STATUS = { pending: "pending", in_progress: "running", completed: "done" };

const taskStatusOf = (status, fallback = "pending") =>
  Object.hasOwn(TASK_STATUS, status) ? TASK_STATUS[status] : fallback;

const withTask = (pointer, task) => {
  const index = pointer.tasks.findIndex((item) => item.id === task.id);
  if (index < 0) return { ...pointer, tasks: [...pointer.tasks, task].slice(-TASKS_MAX) };
  return { ...pointer, tasks: pointer.tasks.map((item, at) => (at === index ? task : item)) };
};

const fingerprint = (text) =>
  `id-${createHash("sha256").update(text).digest("hex").slice(0, FINGERPRINT_CHARS)}`;

const taskId = (value) => {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const id = String(value);
  if (id === "") return "";
  return PLAIN_ID.test(id) && redact(id) === id ? id : fingerprint(id);
};

const earlyStatus = (pointer, id, status) => ({
  ...pointer,
  early: Object.fromEntries(Object.entries({ ...pointer.early, [id]: status }).slice(-TASKS_MAX)),
});

const earlyOf = (pointer, id) =>
  Object.hasOwn(pointer.early ?? {}, id) ? pointer.early[id] : undefined;

const recordTask = (event, id, status, subject, { created = false, updated = false } = {}) => {
  if (!id) return;
  changePointer(event, (pointer) => {
    const known = pointer.tasks.find((item) => item.id === id);
    const text = subject ? short(subject, TASK_SUBJECT_MAX) : (known?.subject ?? "");
    const early = earlyOf(pointer, id);
    if (early === DELETED) return null;
    if (!text) {
      return updated && (status !== "pending" || early) ? earlyStatus(pointer, id, status) : null;
    }
    const next = created ? (known?.status ?? early ?? status) : status;
    return withTask(pointer, { id, subject: text, status: next, at: Date.now() });
  });
};

const leadOnly = (handle) => (event) => {
  if (!event.agentId) handle(event);
};

export const onTaskCreated = leadOnly((event) =>
  recordTask(event, taskId(event.input.taskId), "pending", event.input.subject, { created: true })
);

export const onTaskCompleted = leadOnly((event) =>
  recordTask(event, taskId(event.input.taskId), "done", event.input.subject)
);

const dropTask = (event, id) =>
  changePointer(event, (pointer) => ({
    ...earlyStatus(pointer, id, DELETED),
    tasks: pointer.tasks.filter((item) => item.id !== id),
  }));

export const onTaskUpdate = leadOnly((event) => {
  const { status, subject } = event.input;
  const id = taskId(event.input.taskId);
  if (!id) return;
  if (status === DELETED) return dropTask(event, id);
  if (!Object.hasOwn(TASK_STATUS, status)) return;
  recordTask(event, id, TASK_STATUS[status], typeof subject === "string" ? subject : "", {
    updated: true,
  });
});

export const onTodos = leadOnly((event) => {
  const { todos } = event.input;
  if (!Array.isArray(todos)) return;
  const now = Date.now();
  const tasks = todos
    .filter((todo) => typeof todo?.content === "string" && todo.content.trim())
    .map((todo, index) => ({
      id: `todo-${index + 1}`,
      subject: short(todo.content, TASK_SUBJECT_MAX),
      status: taskStatusOf(todo.status),
      at: now,
    }));
  if (todos.length > 0 && tasks.length === 0) return;
  changePointer(event, (pointer) => ({ ...pointer, tasks: tasks.slice(0, TASKS_MAX) }));
});

export const nextLineOf = (message) => {
  if (typeof message !== "string") return "";
  const lines = cutLines(message.slice(-NEXT_TAIL_CHARS)).split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index--) {
    const rest = NEXT_LINE.exec(lines[index])?.[1].replace(NEXT_LEAD, "");
    if (rest) return short(rest, NEXT_MAX_CHARS);
  }
  return "";
};

export const setNext = (event, next) => {
  if (!next) return;
  changePointer(event, (pointer) => (pointer.next === next ? null : { ...pointer, next }));
};

export const onNext = (event) => {
  if (!event.agentId) setNext(event, nextLineOf(event.lastMessage));
};
