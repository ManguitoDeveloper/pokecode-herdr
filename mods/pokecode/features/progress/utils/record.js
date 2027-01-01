import { hasHiddenChars } from "../../../shared/utils/file-names.js";
import { POINTER_VERSION, isAllowedPath } from "../progress.model.js";

const SESSION_ID = /^[A-Za-z0-9_-]{1,100}$/;
const PATH_MAX = 4096;
const TOPIC_MAX = 200;
const TOPICS_MAX = 5;
const TASKS_MAX = 200;
const LINE_MAX = 2000;
const APPROVALS = new Set(["chat", "plan-mode"]);

export const isSessionId = (value) => typeof value === "string" && SESSION_ID.test(value);

export const folderPath = (value) =>
  typeof value === "string" &&
  value.startsWith("/") &&
  value.length <= PATH_MAX &&
  !hasHiddenChars(value)
    ? value
    : null;

const filePath = (value) => (folderPath(value) !== null && isAllowedPath(value) ? value : null);

const timeOf = (value) => (Number.isFinite(value) && value > 0 ? value : null);

const isTopicName = (value) =>
  typeof value === "string" &&
  value !== "" &&
  value.length <= TOPIC_MAX &&
  !hasHiddenChars(value) &&
  !(value in Object.prototype);

function authorOf(by) {
  if (by === undefined) return null;
  return by === "write" ? "write" : "read";
}

export function topicOf(entry) {
  if (!entry || !isTopicName(entry.topic)) return null;
  const checklist = filePath(entry.checklist);
  const plan = filePath(entry.plan);
  if (checklist === null && plan === null) return null;
  return { topic: entry.topic, checklist, plan, at: timeOf(entry.at) ?? 0, by: authorOf(entry.by) };
}

function topicsOf(list) {
  const found = new Map();
  for (const entry of Array.isArray(list) ? list : []) {
    const topic = topicOf(entry);
    if (topic !== null && !found.has(topic.topic)) found.set(topic.topic, topic);
  }
  return [...found.values()].slice(0, TOPICS_MAX);
}

const tasksOf = (list) =>
  (Array.isArray(list) ? list : [])
    .filter((task) => typeof task?.subject === "string" && task.subject !== "")
    .slice(0, TASKS_MAX)
    .map((task) => ({
      id: typeof task.id === "string" || Number.isFinite(task.id) ? task.id : null,
      subject: task.subject.slice(0, LINE_MAX),
      status: typeof task.status === "string" ? task.status : "pending",
    }));

function approvalOf(approved) {
  const at = timeOf(approved?.at);
  const plan = filePath(approved?.plan);
  if (at === null || plan === null || !APPROVALS.has(approved.via)) return null;
  return { at, via: approved.via, plan };
}

export function parseRecord(text) {
  try {
    const record = JSON.parse(text);
    if (record?.v !== POINTER_VERSION) return null;
    return {
      v: POINTER_VERSION,
      cwd: folderPath(record.cwd),
      seen: timeOf(record.seen),
      topics: topicsOf(record.topics),
      approved: approvalOf(record.approved),
      tasks: tasksOf(record.tasks),
      next: typeof record.next === "string" ? record.next.slice(0, LINE_MAX) : null,
    };
  } catch {
    return null;
  }
}
