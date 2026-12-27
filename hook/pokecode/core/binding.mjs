import { basename, dirname, isAbsolute, normalize } from "node:path";
import { clip } from "../../pokecode-cues.mjs";
import { changePointer } from "./pointer.mjs";
import { expandHome } from "./text.mjs";

const TOPICS_MAX = 5;
const CHECKLIST_PATH = /\/(?:\.claude|\.agents\/state)\/human-plan\/([^/]+)\/CHECKLIST\.md$/;
const PLAN_PATH = /\/(?:\.claude|\.agents\/state)\/plans\/([^/]+)\.md$/;
const STATE_ROOT = /^(.*\/(?:\.claude|\.agents\/state))\//;
const TEMPLATE_PLAN = "TEMPLATE";
const APPROVAL =
  /^(?:ok\b[\s,.:;!-]*)?(?:(?:approved?|aprobado|apruebo)(?![\p{L}\p{M}\p{N}_])|go(?: ahead(?![\p{L}\p{M}\p{N}_])|(?=[\s.!]*$)))/iu;
const REFUSAL =
  /\?|(?<![\p{L}\p{M}\p{N}_])(?:not|no|yet|but|wait|never|nothing|don['’]t|except|until|only|cancel|later|pero|espera|cuando|todavía|nunca)(?![\p{L}\p{M}\p{N}_])/iu;
const SENTENCE_END = /[.!](?=\s|$)|\n/;
const PASTED_BLOCK = /<pasted_content[^<>]{0,200}>[\s\S]*?(?:<\/pasted_content[^<>]{0,200}>|$)/gi;
const PASTED_END = /<\/pasted_content[^<>]{0,200}>/gi;
const PATH_MAX_CHARS = 4096;

const isPathText = (value) =>
  typeof value === "string" && value !== "" && value.length <= PATH_MAX_CHARS;

const bindingOf = (rawPath) => {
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

const sameRoot = (entry, path) => rootOf(entry.checklist ?? entry.plan) === rootOf(path);

const withBinding = (pointer, { topic, field, path }, now) => {
  const [first] = pointer.topics;
  if (first?.topic === topic && first[field] === path) return null;
  const known = pointer.topics.find((entry) => entry.topic === topic && sameRoot(entry, path));
  const entry = {
    topic,
    checklist: known?.checklist ?? null,
    plan: known?.plan ?? null,
    [field]: path,
    at: now,
  };
  return {
    ...pointer,
    topics: [entry, ...pointer.topics.filter((item) => item.topic !== topic)].slice(0, TOPICS_MAX),
  };
};

const bindPath = (event) => {
  const binding = bindingOf(event.input.path);
  if (!binding) return;
  changePointer(event, (pointer) => withBinding(pointer, binding, Date.now()));
};

export const onWrote = (event) => bindPath(event);

export const onRead = (event) => {
  if (event.tool === "read" && !event.agentId) bindPath(event);
};

export const onPlanMode = (event, adapter) => {
  const raw = event.planPath;
  if (!isPathText(raw)) return;
  const path = normalize(expandHome(raw));
  if (dirname(path) !== adapter.planDir() || !path.endsWith(".md")) return;
  const now = Date.now();
  changePointer(event, (pointer) => {
    const bound =
      withBinding(pointer, { topic: basename(path, ".md"), field: "plan", path }, now) ?? pointer;
    return { ...bound, approved: { at: now, via: "plan-mode", plan: path } };
  });
};

const typedOf = (prompt) => clip(prompt).replace(PASTED_BLOCK, " ").replace(PASTED_END, " ").trim();

const isApproval = (prompt) => {
  if (typeof prompt !== "string") return false;
  const typed = typedOf(prompt);
  const said = APPROVAL.exec(typed);
  if (!said) return false;
  const [sentence] = typed.slice(said[0].length).split(SENTENCE_END, 1);
  return !REFUSAL.test(sentence);
};

export const markApproval = (event) => {
  if (!isApproval(event.prompt)) return;
  changePointer(
    event,
    (pointer) => {
      const plan = pointer.topics[0]?.plan ?? null;
      if (!plan) return null;
      return { ...pointer, approved: { at: Date.now(), via: "chat", plan } };
    },
    { create: false }
  );
};
