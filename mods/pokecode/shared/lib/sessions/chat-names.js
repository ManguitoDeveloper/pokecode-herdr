import { hasHiddenChars } from "../../utils/file-names.js";

export const NAME_LIMIT = 60;
export const NAMES_KEPT = 500;
export const DOUBLE_CLICK_MS = 400;
export const REFUSED_NOTICE = "That name has hidden characters, so it was not saved.";

const SESSION_ID = /^[A-Za-z0-9_-]{1,80}$/;
const SESSION_FILE = /\.jsonl$/;
const BRAIN_LOG =
  /\/brain\/([A-Za-z0-9_-]{1,80})\/\.system_generated\/logs\/transcript(?:_full)?\.jsonl$/;

export function clipName(text) {
  return [...text].slice(0, NAME_LIMIT).join("");
}

export function capName(text) {
  return clipName(text).trimEnd();
}

export function parseName(text) {
  const trimmed = String(text ?? "").trim();
  if (trimmed === "") return { kind: "reset" };
  if (hasHiddenChars(trimmed)) return { kind: "refused" };
  return { kind: "set", name: capName(trimmed) };
}

export function transcriptSession(path) {
  const brain = BRAIN_LOG.exec(String(path ?? ""));
  if (brain !== null) return brain[1];
  const file = String(path ?? "")
    .split("/")
    .pop();
  if (!SESSION_FILE.test(file)) return null;
  const id = file.replace(SESSION_FILE, "");
  if (!SESSION_ID.test(id)) return null;
  return id;
}

export function nameOf(names, session) {
  if (session === null || session === undefined || !Object.hasOwn(names, session)) return null;
  return names[session];
}

export function withName(names, session, parsed) {
  const rest = Object.entries(names).filter(([key]) => key !== session);
  if (parsed.kind !== "set") return Object.fromEntries(rest);
  return Object.fromEntries([...rest, [session, parsed.name]].slice(-NAMES_KEPT));
}

export function parseNames(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const entries = Object.entries(value).filter(
    ([key, name]) =>
      SESSION_ID.test(key) && typeof name === "string" && parseName(name).kind === "set"
  );
  return Object.fromEntries(
    entries.map(([key, name]) => [key, capName(name.trim())]).slice(-NAMES_KEPT)
  );
}

export function createDoubleClick({ now = Date.now, ms = DOUBLE_CLICK_MS } = {}) {
  let last = null;
  return {
    tap(key) {
      const at = now();
      const hit = last !== null && last.key === key && at - last.at <= ms;
      last = null;
      if (!hit) last = { key, at };
      return hit;
    },
    reset() {
      last = null;
    },
  };
}
