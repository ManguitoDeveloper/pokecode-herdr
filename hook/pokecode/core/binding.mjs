import { realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, normalize } from "node:path";
import { changePointer } from "./pointer.mjs";
import { expandHome } from "./text.mjs";

const TOPICS_MAX = 5;
const CHECKLIST_PATH = /\/(?:\.claude|\.agents\/state)\/human-plan\/([^/]+)\/CHECKLIST\.md$/;
const PLAN_PATH = /\/(?:\.claude|\.agents\/state)\/plans\/([^/]+)\.md$/;
const STATE_ROOT = /^(.*\/(?:\.claude|\.agents\/state))\//;
const TEMPLATE_PLAN = "TEMPLATE";
const PATH_MAX_CHARS = 4096;

const isPathText = (value) =>
  typeof value === "string" && value !== "" && value.length <= PATH_MAX_CHARS;

export const bindingOf = (rawPath) => {
  if (!isPathText(rawPath)) return null;
  const path = normalize(expandHome(rawPath));
  if (!isAbsolute(path)) return null;
  const checklist = CHECKLIST_PATH.exec(path);
  if (checklist) return { topic: checklist[1], field: "checklist", path };
  const plan = PLAN_PATH.exec(path);
  if (plan && plan[1] !== TEMPLATE_PLAN) return { topic: plan[1], field: "plan", path };
  return null;
};

const rootOf = (path) => STATE_ROOT.exec(path ?? "")?.[1];

const folderId = (path) => {
  try {
    const { dev, ino } = statSync(path, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return path;
  }
};

const sameRoot = (entry, path) => {
  const known = rootOf(entry.checklist ?? entry.plan);
  const root = rootOf(path);
  return known === root || folderId(known) === folderId(root);
};

const realOf = (path) => {
  try {
    const real = realpathSync(path);
    return bindingOf(real) ? real : path;
  } catch {
    return path;
  }
};

const unlinked = (known, binding) => {
  if (!known || rootOf(known.checklist ?? known.plan) === rootOf(binding.path))
    return { known, binding };
  return {
    known: { ...known, checklist: realOf(known.checklist), plan: realOf(known.plan) },
    binding: { ...binding, path: realOf(binding.path) },
  };
};

const isWritten = (entry) => entry.by === "write";

const isShadowed = (namesake, known, by) =>
  by === "read" && !known && namesake !== undefined && isWritten(namesake);

const placeOf = (topics, known, { by, written, topic }) => {
  if (by === "read" && known && isWritten(known)) return topics.indexOf(known);
  if (written) return 0;
  return topics.filter((entry) => entry.topic !== topic && isWritten(entry)).length;
};

const isInPlace = (current, { topic, field, path }, written) =>
  current?.topic === topic && current[field] === path && isWritten(current) === written;

export const withBinding = (pointer, spelled, { by, at }) => {
  const namesake = pointer.topics.find((entry) => entry.topic === spelled.topic);
  const same = namesake && sameRoot(namesake, spelled.path) ? namesake : undefined;
  if (isShadowed(namesake, same, by)) return null;
  const { known, binding } = unlinked(same, spelled);
  const { topic, field, path } = binding;
  const written = by === "write" || Boolean(known && isWritten(known));
  const place = placeOf(pointer.topics, same, { by, written, topic });
  if (place >= TOPICS_MAX || isInPlace(pointer.topics[place], binding, written)) return null;
  const entry = {
    topic,
    checklist: known?.checklist ?? null,
    plan: known?.plan ?? null,
    [field]: path,
    at,
    by: written ? "write" : "read",
  };
  const others = pointer.topics.filter((item) => item.topic !== topic);
  return { ...pointer, topics: others.toSpliced(place, 0, entry).slice(0, TOPICS_MAX) };
};

const bindPath = (event, by) => {
  const binding = bindingOf(event.input.path);
  if (!binding) return;
  changePointer(event, (pointer) => withBinding(pointer, binding, { by, at: Date.now() }));
};

export const onWrote = (event) => bindPath(event, "write");

export const onRead = (event) => {
  if (event.tool === "read" && !event.agentId) bindPath(event, "read");
};

export const onPlanMode = (event, adapter) => {
  const raw = event.planPath;
  if (!isPathText(raw)) return;
  const path = normalize(expandHome(raw));
  if (dirname(path) !== adapter.planDir() || !path.endsWith(".md")) return;
  const at = Date.now();
  const binding = { topic: basename(path, ".md"), field: "plan", path };
  changePointer(event, (pointer) => ({
    ...(withBinding(pointer, binding, { by: "write", at }) ?? pointer),
    approved: { at, via: "plan-mode", plan: path },
  }));
};
