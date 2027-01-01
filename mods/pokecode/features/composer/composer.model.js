import {
  hasHiddenChars,
  isMentionable,
  leftTruncate,
  stripHidden,
} from "../../shared/utils/file-names.js";
import { httpsUrl } from "../bench/refs.js";
import { DEFAULT_ID, capable, harnessOf } from "../../shared/lib/harness/harness.js";
import {
  ANTIGRAVITY_COMMANDS,
  ANTIGRAVITY_MODES,
} from "../../shared/lib/harness/antigravity-controls.constants.js";

export const MAX_ATTACHMENTS = 20;
export const MAX_ROWS = 8;
const MAX_RELATIVE_PATH = 120;
export const LONG_PATH_NOTICE = "That path is too long to attach, so it was not attached.";
const SWITCH_BY_POPUP = {
  model: "modelPicker",
  effort: "modelPicker",
  mode: "modeSwitch",
  slash: "slashCommands",
};

const OWN_MODES_BY_ID = Object.freeze({ antigravity: ANTIGRAVITY_MODES });
const OWN_COMMANDS_BY_ID = Object.freeze({ antigravity: ANTIGRAVITY_COMMANDS });

function harnessFor(props) {
  return harnessOf(props?.terminal?.harness ?? props?.meta?.harness ?? DEFAULT_ID);
}

export function otherName(props) {
  const harness = harnessFor(props);
  return harness.id === DEFAULT_ID ? null : harness.name;
}

export function sharesPrompts(props) {
  return otherName(props) === null;
}

export function promptsStale(previous, next) {
  if (sharesPrompts(previous) !== sharesPrompts(next)) return true;
  return next.chat !== previous.chat && !sharesPrompts(next);
}

export function canCompose(props) {
  return capable(harnessFor(props), "compose");
}

export function shellLook(props, text) {
  return isBashText(text) && capable(harnessFor(props), "engineChat");
}

export function canStop(props) {
  return capable(harnessFor(props), "stop");
}

export function offers(props, kind) {
  const needed = SWITCH_BY_POPUP[kind];
  if (needed === undefined) return true;
  const harness = harnessFor(props);
  if (!capable(harness, needed)) return false;
  return needed !== "modelPicker" || listsModels(props, harness);
}

function listsModels(props, harness) {
  if (capable(harness, "engineChat")) return true;
  return props?.link?.state?.hello?.modelHarnesses?.includes(harness.id) === true;
}

export function ownCommands(props) {
  return OWN_COMMANDS_BY_ID[harnessFor(props).id] ?? null;
}

export function ownModes(props) {
  return OWN_MODES_BY_ID[harnessFor(props).id] ?? null;
}

export function modeWords(props, mode) {
  const own = ownModes(props)?.find((entry) => entry.value === mode);
  if (own) return { short: own.short, full: own.label };
  return { short: modeShortLabel(mode), full: modeLabel(mode) };
}

export const ATTACH_KEY = "pokecode.attach";
export const FILE_TOKEN = "file:";
export const LINK_TOKEN = "link:";
export const IMAGE_TOKEN = "image:";
const ASLEEP_STATES = new Set(["closed", "terminal"]);
export const EFFORT_OFF = "Set effort in the terminal";
const BUSY_TIP = "Still applying the last change";

const IMAGE_FILE = /\.(png|jpe?g|gif|webp|heic|tiff?|bmp)$/i;
const SPACE = /\s/;
const WORD_END = /\w$/;
const NUMBER = /^\d+$/;
const DOTTED = /^[\d.]+$/;
const MODEL_DATE = /-\d{8}$/;
const MODEL_FLAGS = /\[[^\]]*\]$/;

const MODE_LABEL = {
  default: "Ask before edits",
  acceptEdits: "Edit automatically",
  plan: "Plan mode",
  auto: "Auto",
  dontAsk: "Don't ask",
  bypassPermissions: "Bypass permissions",
};

const MODE_SHORT = {
  default: "Ask",
  acceptEdits: "Edits",
  plan: "Plan",
  auto: "Auto",
  dontAsk: "Don't ask",
  bypassPermissions: "Bypass",
};

const CLIPBOARD_SCRIPT = `
function run(argv) {
  ObjC.import("AppKit");
  let board = $.NSPasteboard.generalPasteboard;
  if (argv[1] !== undefined) board = $.NSPasteboard.pasteboardWithName(argv[1]);
  const files = [];
  const items = board.pasteboardItems;
  for (let at = 0; at < items.count; at += 1) {
    const text = items.objectAtIndex(at).stringForType($("public.file-url"));
    if (text.js === undefined) continue;
    const url = $.NSURL.URLWithString(text);
    if (url.isNil() || !url.isFileURL) continue;
    files.push(ObjC.unwrap(url.filePathURL.path));
  }
  if (files.length > 0) return JSON.stringify(files);
  const kinds = [["png", $.NSPasteboardTypePNG], ["tiff", $.NSPasteboardTypeTIFF]];
  for (const [extension, type] of kinds) {
    const data = board.dataForType(type);
    if (data.js !== undefined && data.length > 0) {
      const target = argv[0] + "." + extension;
      data.writeToFileAtomically(target, true);
      return JSON.stringify([target]);
    }
  }
  return "[]";
}
`;

export function baseName(path) {
  return path.split("/").pop();
}

export function isImagePath(path) {
  return IMAGE_FILE.test(path);
}

export function isBashText(text) {
  return text.startsWith("!");
}

export function isNewlineGrowth(before, after) {
  if (after.length !== before.length + 1) return false;
  let at = 0;
  while (at < before.length && before[at] === after[at]) at += 1;
  return after[at] === "\n" && after.slice(at + 1) === before.slice(at);
}

export function enterBefore(track, after) {
  if (after === track.value && isNewlineGrowth(track.prev, track.value))
    return { text: track.prev, content: track.prevContent };
  return { text: track.value, content: track.content };
}

export function onEnter(event, before, after) {
  const grew = isNewlineGrowth(before, after);
  if (event?.shift === true) return { send: false, text: after, insertNewline: !grew };
  if (grew) return { send: true, text: before, insertNewline: false };
  return { send: true, text: after, insertNewline: false };
}

export function filesOf(tokens) {
  const seen = new Set();
  for (const span of tokens ?? []) {
    const id = span?.token?.id;
    if (typeof id === "string" && id.startsWith(FILE_TOKEN)) seen.add(id.slice(FILE_TOKEN.length));
  }
  return [...seen];
}

export function relativeTo(path, cwd) {
  if (cwd && path.startsWith(`${cwd}/`)) return path.slice(cwd.length + 1);
  return path;
}

export function tooLong(path, cwd, relative = null) {
  const shown = relativeTo(path, cwd);
  if (shown === path && typeof relative === "string") return relative.length > MAX_RELATIVE_PATH;
  return shown.length > MAX_RELATIVE_PATH;
}

export function tokenTip(id, cwd) {
  if (id.startsWith(LINK_TOKEN)) return id.slice(LINK_TOKEN.length);
  for (const prefix of [FILE_TOKEN, IMAGE_TOKEN]) {
    if (id.startsWith(prefix)) return relativeTo(id.slice(prefix.length), cwd);
  }
  return id;
}

export function mentionOf(path, cwd) {
  const shown = relativeTo(path, cwd);
  if (SPACE.test(shown) || !WORD_END.test(shown)) return `@"${shown}"`;
  return `@${shown}`;
}

export function fileToken(path, cwd) {
  return {
    id: `${FILE_TOKEN}${path}`,
    text: mentionOf(path, cwd),
    label: leftTruncate(relativeTo(path, cwd), CHIP_LABEL_MAX),
  };
}

function sendDraft(chat, text, images, files) {
  const trimmed = text.replace(/\s+$/, "");
  if (trimmed === "" && images.length === 0 && files.length === 0) return null;
  return { op: "send", args: { chat, text: trimmed, images, files } };
}

function bashDraft(chat, text) {
  const command = text.slice(1).trim();
  if (command === "") return null;
  return { op: "bash", args: { chat, command } };
}

export function draftOp(chat, draft) {
  const text = draft?.text ?? "";
  if (isBashText(text)) return bashDraft(chat, text);
  return sendDraft(chat, text, draft?.images ?? [], draft?.files ?? []);
}

const PATH_KINDS = new Set(["image", "file", "folder"]);
const LENGTH_LIMITED = new Set(["file", "folder"]);
const MAX_LINK_TITLE = 200;
const MAX_TEXT = 2000;
const CHIP_LABEL_MAX = 32;

function validPath(path) {
  return typeof path === "string" && path.length > 1 && path.startsWith("/") && isMentionable(path);
}

function validThumb(thumb) {
  return validPath(thumb) && IMAGE_FILE.test(thumb);
}

function validAttachItem(item) {
  if (PATH_KINDS.has(item?.kind)) return validPath(item.path);
  if (item?.kind === "link") return httpsUrl(item.url) !== null;
  if (item?.kind === "text")
    return (
      typeof item.text === "string" &&
      item.text.trim() !== "" &&
      item.text.length <= MAX_TEXT &&
      !hasHiddenChars(item.text)
    );
  return false;
}

export function nextAttach(current, items, now) {
  const last = Number.isInteger(current?.seq) ? current.seq : 0;
  return { seq: last + 1, at: now, items };
}

export function attachItems(attach, lastSeq, cwd = "") {
  const seq = attach?.seq;
  if (!Number.isInteger(seq) || seq <= lastSeq || !Array.isArray(attach.items))
    return { seq: lastSeq, items: [], tooLong: false };
  const valid = attach.items.filter(validAttachItem);
  const items = valid.filter(
    (item) => !LENGTH_LIMITED.has(item.kind) || !tooLong(item.path, cwd, item.relative)
  );
  return { seq, items, tooLong: items.length < valid.length };
}

export function attachEdits(items, { terminal = false, cwd = "" } = {}) {
  const edits = [];
  for (const item of items) {
    if (item.kind === "image" && !terminal)
      edits.push({
        type: "image",
        path: item.path,
        thumb: validThumb(item.thumb) ? item.thumb : null,
      });
    if (PATH_KINDS.has(item.kind) && terminal)
      edits.push({ type: "text", text: mentionOf(item.path, cwd) });
    if (PATH_KINDS.has(item.kind) && !terminal && item.kind !== "image")
      edits.push({ type: "mention", path: item.path, relative: item.relative ?? null });
    if (item.kind === "link" && !terminal)
      edits.push({
        type: "link",
        url: item.url,
        title: stripHidden(item.title).slice(0, MAX_LINK_TITLE),
      });
    if (item.kind === "link" && terminal) edits.push({ type: "text", text: item.url });
    if (item.kind === "text") edits.push({ type: "text", text: item.text });
  }
  return edits;
}

export function imageToken(path) {
  const name = baseName(path);
  return { id: `${IMAGE_TOKEN}${path}`, text: `[Image: ${name}]`, label: name };
}

export function linkToken(url, title) {
  const label = title.trim() === "" ? url : title.trim();
  return { id: `${LINK_TOKEN}${url}`, text: url, label };
}

export function sendBlocked(meta) {
  return meta?.state === "starting";
}

export function isAsleep(meta) {
  return ASLEEP_STATES.has(meta?.state);
}

export function escapeAction({ working, empty }) {
  if (working && empty) return "stop";
  return "leave";
}

export function ringName({ error, bash, focused }) {
  if (error) return "red";
  if (bash) return "amber";
  if (focused) return "blue";
  return null;
}

export function promptList(reply) {
  const list = reply?.prompts;
  if (!Array.isArray(list)) return [];
  return list.map((entry) => entry?.text).filter((text) => typeof text === "string" && text !== "");
}

export function canRecall(text, range, browsing) {
  if (browsing || text === "") return true;
  return range?.start === 0 && range?.end === 0;
}

export function historyStep(history, dir, text, prompts) {
  if (dir === "up") {
    const index = history.index + 1;
    if (index >= prompts.length) return null;
    const stash = history.index === -1 ? text : history.stash;
    return { index, stash, text: prompts[index] };
  }
  if (history.index === -1) return null;
  const index = history.index - 1;
  if (index === -1) return { index, stash: null, text: history.stash };
  return { index, stash: history.stash, text: prompts[index] };
}

export function onToken(tokens, from, to) {
  return (tokens ?? []).some((span) => span.range.start <= from && span.range.end >= to);
}

export function absolutePath(cwd, path) {
  const bare = path.replace(/\/+$/, "");
  if (bare.startsWith("/")) return bare;
  return `${cwd}/${bare}`;
}

function titleCase(word) {
  return `${word[0].toUpperCase()}${word.slice(1)}`;
}

function joinVersion(words, part) {
  const last = words.length - 1;
  if (NUMBER.test(part) && last >= 0 && DOTTED.test(words[last]))
    return [...words.slice(0, last), `${words[last]}.${part}`];
  return [...words, part];
}

export function modelLabel(model) {
  if (typeof model !== "string" || model === "") return null;
  const bare = model
    .replace(/^claude-/, "")
    .replace(MODEL_FLAGS, "")
    .replace(MODEL_DATE, "");
  const words = bare
    .split("-")
    .filter((part) => part !== "")
    .reduce(joinVersion, []);
  return words.map((word) => (DOTTED.test(word) ? word : titleCase(word))).join(" ");
}

export function effortLabel(level) {
  if (typeof level !== "string" || level === "") return null;
  return titleCase(level);
}

export function modeLabel(mode) {
  if (typeof mode !== "string" || mode === "") return null;
  return MODE_LABEL[mode] ?? titleCase(mode);
}

const PILL_LABEL_MAX = 18;
export const MODE_PILL_MAX = 9;

export function modeShortLabel(mode) {
  if (typeof mode !== "string" || mode === "") return null;
  return MODE_SHORT[mode] ?? fitLabel(titleCase(mode), MODE_PILL_MAX);
}

export function fitLabel(label, max = PILL_LABEL_MAX) {
  if (typeof label !== "string" || label.length <= max) return label;
  return `${label.slice(0, max - 1).trimEnd()}…`;
}

export function pillOffReason(field, { terminal, busy }) {
  if (busy) return BUSY_TIP;
  if (field === "effort" && terminal?.effort === false) return EFFORT_OFF;
  return null;
}

export const interruptOp = (chat) => ({ op: "interrupt", args: { chat } });

export async function readClipboardImages({ exec, dir, id, board = null }) {
  await exec("/bin/mkdir", ["-p", "-m", "700", dir]);
  const named = board === null ? [] : [board];
  const result = await exec("/usr/bin/osascript", [
    "-l",
    "JavaScript",
    "-e",
    CLIPBOARD_SCRIPT,
    `${dir}/${id}`,
    ...named,
  ]);
  try {
    const paths = JSON.parse(result.stdout);
    return Array.isArray(paths)
      ? paths.filter((path) => typeof path === "string" && path !== "")
      : [];
  } catch {
    return [];
  }
}
