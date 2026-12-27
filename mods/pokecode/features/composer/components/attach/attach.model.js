import {
  FILE_TOKEN,
  IMAGE_TOKEN,
  LINK_TOKEN,
  absolutePath,
  baseName,
  isImagePath,
} from "../../composer.model.js";

export const STRIP = Object.freeze({ thumb: 48, chip: 132, gap: 8, more: 40, chipHeight: 32 });

const SPACE = " ";
const MENTION_ID = "mention:";

function imageItem(path, info) {
  return {
    id: `${IMAGE_TOKEN}${path}`,
    kind: "image",
    name: baseName(path),
    path,
    preview: info(path),
    source: "image",
  };
}

function pathItem(id, path, info) {
  const preview = info(path);
  let kind = "file";
  if (isImagePath(path)) kind = "image";
  if (kind === "file" && preview?.folder === true) kind = "folder";
  return { id, kind, name: baseName(path.replace(/\/+$/, "")), path, preview, source: "token" };
}

function spanItem(span, info) {
  const id = span?.token?.id;
  if (typeof id !== "string") return null;
  if (id.startsWith(FILE_TOKEN)) return pathItem(id, id.slice(FILE_TOKEN.length), info);
  if (id.startsWith(LINK_TOKEN))
    return {
      id,
      kind: "link",
      name: span.token.label ?? id.slice(LINK_TOKEN.length),
      path: id.slice(LINK_TOKEN.length),
      preview: null,
      source: "token",
    };
  return null;
}

/** @param {{ info?: (...args: any[]) => any, [key: string]: any }} options */
export function stripItems({ images = [], spans = [], info = () => null, text = null, cwd = "" }) {
  const items = images.map((image) => imageItem(image.path, info));
  const seen = new Set(items.map((item) => item.id));
  for (const span of spans) {
    const item = spanItem(span, info);
    if (item !== null && !seen.has(item.id)) {
      seen.add(item.id);
      items.push(item);
    }
  }
  const mentioned = text === null ? [] : mentionedImages(text, cwd, info);
  for (const item of mentioned) {
    if (!items.some((entry) => entry.path === item.path)) items.push(item);
  }
  return items;
}

export function itemWidth(item) {
  if (item.kind === "image") return STRIP.thumb;
  return STRIP.chip;
}

export function fitStrip(items, width) {
  if (!(width > 0)) return { shown: items, hidden: 0 };
  const total =
    items.reduce((sum, item) => sum + itemWidth(item), 0) +
    STRIP.gap * Math.max(0, items.length - 1);
  if (total <= width) return { shown: items, hidden: 0 };
  const budget = width - STRIP.more - STRIP.gap;
  const shown = [];
  let used = 0;
  for (const item of items) {
    const next = used + itemWidth(item) + STRIP.gap * Math.min(shown.length, 1);
    if (next > budget) break;
    shown.push(item);
    used = next;
  }
  return { shown, hidden: items.length - shown.length };
}

export function nextHover(current, id, hovered) {
  if (hovered) return id;
  if (current === id) return null;
  return current;
}

function cutRange(content, start, end) {
  const length = end - start;
  const tokens = [];
  for (const span of content.tokens ?? []) {
    if (span.range.end <= start) tokens.push(span);
    if (span.range.start >= end)
      tokens.push({
        ...span,
        range: { start: span.range.start - length, end: span.range.end - length },
      });
  }
  return { text: content.text.slice(0, start) + content.text.slice(end), tokens };
}

function withSpace(text, end) {
  if (text[end] === SPACE) return end + 1;
  return end;
}

export function withoutToken(content, id) {
  const span = (content?.tokens ?? []).find((entry) => entry.token.id === id);
  if (span === undefined) return content;
  return cutRange(content, span.range.start, withSpace(content.text, span.range.end));
}

export function withoutMention(content, raw) {
  const start = content?.text?.indexOf(raw) ?? -1;
  if (start === -1) return content;
  return cutRange(content, start, withSpace(content.text, start + raw.length));
}

const SEPARATORS = "。、？！";
const QUOTED_MENTION = new RegExp(String.raw`(^|[\s${SEPARATORS}])@"([^"]+)"`, "g");
const AGENT_SUFFIX = " (agent)";

function isWordAt(text, at) {
  const code = text.charCodeAt(at);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    code === 95 ||
    (code >= 97 && code <= 122)
  );
}

function tokenMention(token) {
  let at = token.indexOf("@");
  while (at > 0 && !SEPARATORS.includes(token[at - 1])) at = token.indexOf("@", at + 1);
  if (at === -1) return null;
  let end = token.length;
  while (end >= at + 2 && isWordAt(token, end - 1) === isWordAt(token, end)) end -= 1;
  if (end < at + 2) return null;
  const cut = token.slice(at + 1, end);
  if (cut.startsWith('"')) return null;
  return { raw: token.slice(at), cut, whole: token.slice(at + 1), offset: at };
}

export function mentionedPaths(text, cwd) {
  const source = String(text ?? "");
  const found = [];
  for (const { 1: lead, 2: name, index } of source.matchAll(QUOTED_MENTION)) {
    if (!name.endsWith(AGENT_SUFFIX))
      found.push({ raw: `@"${name}"`, cut: name, whole: name, index: index + lead.length });
  }
  if (source.includes("@")) {
    for (const { 0: token, index } of source.matchAll(/\S+/g)) {
      const mention = tokenMention(token);
      if (mention !== null) found.push({ ...mention, index: index + mention.offset });
    }
  }
  found.sort((a, b) => a.index - b.index);
  const items = [];
  const byKey = new Map();
  for (const { raw, cut, whole, index } of found) {
    const path = absolutePath(cwd ?? "", cut);
    const key = `${raw}\0${path}`;
    const known = byKey.get(key);
    if (known !== undefined) {
      known.starts.push(index);
      continue;
    }
    const item = { raw, path, whole: absolutePath(cwd ?? "", whole), starts: [index] };
    byKey.set(key, item);
    items.push(item);
  }
  return items;
}

/**
 * @param {string} text
 * @param {string} cwd
 * @param {(...args: any[]) => any} [info]
 */
export function mentionedImages(text, cwd, info = () => null) {
  const items = [];
  const seen = new Set();
  for (const { raw, path } of mentionedPaths(text, cwd)) {
    if (!isImagePath(path) || seen.has(path)) continue;
    seen.add(path);
    items.push({
      id: `${MENTION_ID}${raw}`,
      kind: "image",
      name: baseName(path),
      path,
      raw,
      preview: info(path),
      source: "text",
    });
  }
  return items;
}
