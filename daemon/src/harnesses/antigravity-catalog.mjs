import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute } from "node:path";
import { clearHidden } from "../hidden.mjs";
import { OpError } from "../server.mjs";
import { agyEnv, runAgy } from "./agy-run.mjs";

const MODEL_ARGS = Object.freeze(["models"]);
const CHAT_ARGS = Object.freeze(["conversations", "list", "--limit", "0"]);
const TIMEOUT_MS = 5000;
const MAX_BYTES = 262144;
const MAX_CHAT_BYTES = 1048576;
const MAX_MODELS = 100;
const MAX_CHATS = 1000;
const MAX_LINE = 2000;
const TITLE_CHARS = 120;
const MODELS_MS = 10 * 60_000;
const CHATS_MS = 15_000;
const FAILURE_MS = 5000;
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const MODEL_LINE = /^([a-z0-9][a-z0-9.-]{0,63})\t([\w .,&()+/-]{1,60})$/;
const EFFORT_LABEL = / \((low|medium|high|xhigh|max)\)$/i;
const CHAT_HEADER = /^ID +SIZE +MODIFIED +STATUS +TITLE$/;
const NO_CHATS = /^Saved conversations: 0\b/;
const SAVED_CHATS = /^Saved conversations: (\d+)\b/;
const CHAT_ROW =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}) +\d+(?:\.\d+)? [KMGT]?B +(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d) +[a-z_-]+(?: +(.*))?$/;

const unreadable = (what) =>
  new OpError("engine", `agy printed an unreadable ${what}`, "unreadable");

const linesOf = (text) => text.split("\n").map((line) => line.trimEnd());

function modelLine(line) {
  const found = line.length > MAX_LINE ? null : MODEL_LINE.exec(line);
  if (!found) return null;
  const [, id, label] = found;
  const effort = EFFORT_LABEL.exec(label)?.[1].toLowerCase();
  if (!effort || !id.endsWith(`-${effort}`)) return { id, value: id, label, effort: null };
  const value = id.slice(0, -effort.length - 1);
  return { id, value, label: label.replace(EFFORT_LABEL, ""), effort };
}

function modelOf({ value, label }, variants) {
  const sorted = variants.toSorted((a, b) => EFFORTS.indexOf(a.effort) - EFFORTS.indexOf(b.effort));
  return {
    value,
    displayName: label,
    family: value.split("-")[0],
    supportsEffort: sorted.length > 0,
    supportedEffortLevels: sorted.map((variant) => variant.effort),
    variants: sorted,
  };
}

export function parseModels(text) {
  const seen = new Set();
  const groups = new Map();
  for (const line of linesOf(text)) {
    const model = modelLine(line);
    if (!model || seen.has(model.id)) continue;
    seen.add(model.id);
    if (!groups.has(model.value)) {
      if (groups.size === MAX_MODELS) continue;
      groups.set(model.value, { model, variants: [] });
    }
    if (model.effort)
      groups.get(model.value).variants.push({ value: model.id, effort: model.effort });
  }
  if (groups.size === 0) throw unreadable("model list");
  return [...groups.values()].map(({ model, variants }) => modelOf(model, variants));
}

const isAddress = (word) => {
  const at = word.indexOf("@");
  return at > 0 && word.indexOf(".", at + 2) > 0;
};

function titleOf(raw) {
  const title = clearHidden(raw)
    .split(" ")
    .filter((word) => word !== "")
    .map((word) => (isAddress(word) ? "[email]" : word))
    .join(" ")
    .slice(0, TITLE_CHARS);
  return title === "" || title === "(untitled)" ? null : title;
}

function chatOf(line) {
  const found = CHAT_ROW.exec(line.slice(0, MAX_LINE));
  if (!found) return null;
  const [, session, year, month, day, hour, minute, title = ""] = found;
  const updated = new Date(+year, +month - 1, +day, +hour, +minute).getTime();
  return { session, title: titleOf(title), firstPrompt: null, cwd: null, created: null, updated };
}

export function parseChats(text) {
  const lines = linesOf(text);
  const header = lines.findIndex((line) => line.length <= MAX_LINE && CHAT_HEADER.test(line));
  if (header < 0) {
    if (NO_CHATS.test(text)) return [];
    throw unreadable("chat list");
  }
  const chats = new Map();
  let rows = 0;
  for (let at = header + 1; at < lines.length && chats.size < MAX_CHATS; at += 1) {
    const chat = chatOf(lines[at]);
    if (!chat) continue;
    rows += 1;
    if (!chats.has(chat.session)) chats.set(chat.session, chat);
  }
  if (rows > Number(SAVED_CHATS.exec(text)?.[1] ?? Infinity)) throw unreadable("chat list");
  if (chats.size === 0 && !NO_CHATS.test(text)) throw unreadable("chat list");
  return [...chats.values()].sort((a, b) => b.updated - a.updated);
}

async function isFolder(path) {
  if (!isAbsolute(path)) return false;
  return stat(path).then(
    (found) => found.isDirectory(),
    () => false
  );
}

/**
 * @param {{ binary: string | null, env?: Record<string, string | undefined>, now?: () => number, timeoutMs?: number }} options
 */
export function createAntigravityCatalog({
  binary,
  env = process.env,
  now = Date.now,
  timeoutMs = TIMEOUT_MS,
}) {
  const abort = new AbortController();
  const cache = new Map();
  let tail = Promise.resolve();

  async function read(args, label, maxBytes = MAX_BYTES) {
    const cwd = env.HOME ?? homedir();
    const options = { label, cwd, env: agyEnv(env), signal: abort.signal };
    try {
      return await runAgy(binary, args, { ...options, timeoutMs, maxBytes });
    } catch (error) {
      throw new OpError("engine", error.message, error.reason);
    }
  }

  function keep(key, ttl, work) {
    const hit = cache.get(key);
    if (hit && now() < hit.until) return hit.answer;
    const answer = tail.then(work);
    const entry = { answer, until: Infinity };
    cache.set(key, entry);
    tail = answer.then(
      () => {
        entry.until = now() + ttl;
      },
      () => {
        entry.until = now() + FAILURE_MS;
      }
    );
    return answer;
  }

  function installed() {
    if (!binary) throw new OpError("engine", "agy was not found on this computer", "not_found");
  }

  return {
    async models() {
      installed();
      return keep("models", MODELS_MS, async () =>
        parseModels(await read(MODEL_ARGS, "agy models"))
      );
    },
    async chats(cwd) {
      installed();
      if (!(await isFolder(cwd))) throw new OpError("bad_args", "cwd must be an existing folder");
      return keep("chats", CHATS_MS, async () =>
        parseChats(await read(CHAT_ARGS, "agy conversations list", MAX_CHAT_BYTES))
      );
    },
    stop: () => abort.abort(),
  };
}
