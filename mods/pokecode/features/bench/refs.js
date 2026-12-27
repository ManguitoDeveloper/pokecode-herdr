import { hasHiddenChars } from "../../shared/utils/file-names.js";
import { basename } from "./benchmodel.js";

export const MAX_ATTACHMENTS = 20;
export const MAX_LAUNCH = 10;
const OPEN_BIN = "/usr/bin/open";
const BROWSER_HOSTS = Object.freeze(["github.com", "www.github.com"]);

const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const HTTPS = /^https:\/\/([A-Za-z0-9.-]+)(?::(\d{1,5}))?(?:[/?#][^\s\u0000-\u001f\u007f]*)?$/;
const CONTAINER_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const MAX_URL = 2000;
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|heic|tiff?|bmp)$/i;
const FILE_KINDS = new Set(["file", "folder", "image"]);

export function isSafePath(path) {
  return typeof path === "string" && path.length > 1 && path.startsWith("/") && !CONTROL.test(path);
}

export function httpsUrl(url) {
  if (typeof url !== "string" || url.length > MAX_URL || hasHiddenChars(url)) return null;
  const found = HTTPS.exec(url);
  if (found === null) return null;
  if (found[2] !== undefined && found[2] !== "443") return null;
  return url;
}

/** @public */
export function browserTarget(url, hosts = []) {
  const safe = httpsUrl(url);
  if (safe === null) return null;
  const host = HTTPS.exec(safe)[1].toLowerCase();
  if (BROWSER_HOSTS.includes(host) || hosts.includes(host)) return safe;
  return null;
}

export function fileRef({ path, folder = false, relative = null, thumb = null }) {
  if (!isSafePath(path)) return null;
  let kind = "file";
  if (folder) kind = "folder";
  if (!folder && IMAGE_FILE.test(path)) kind = "image";
  return { kind, path, name: basename(path.replace(/\/+$/, "")), relative, thumb };
}

export function prRef({ url, title = "", number = null, repo = "" }) {
  const safe = httpsUrl(url);
  if (safe === null) return null;
  return { kind: "pr", url: safe, title, number, repo, name: title === "" ? safe : title };
}

export function containerRef({ name }) {
  if (typeof name !== "string" || !CONTAINER_NAME.test(name)) return null;
  return { kind: "container", name };
}

export function refsOf(candidates) {
  return candidates.filter((ref) => ref !== null && ref !== undefined);
}

/** @public */
export function familyOf(refs) {
  if (!Array.isArray(refs) || refs.length === 0) return null;
  const kinds = new Set(refs.map((ref) => ref.kind));
  if ([...kinds].every((kind) => FILE_KINDS.has(kind))) return "files";
  if (kinds.size === 1 && kinds.has("pr")) return "pr";
  if (kinds.size === 1 && kinds.has("container")) return "container";
  return null;
}

function pathsOf(refs) {
  return refs.map((ref) => ref.path);
}

export function pinnedArgv(bundle, paths) {
  if (typeof bundle !== "string" || !BUNDLE_ID.test(bundle)) return null;
  if (!Array.isArray(paths) || paths.length === 0 || !paths.every(isSafePath)) return null;
  return [OPEN_BIN, "-b", bundle, "--", ...paths];
}

export function revealArgv(paths) {
  if (!Array.isArray(paths) || paths.length === 0 || !paths.every(isSafePath)) return null;
  return [OPEN_BIN, "-R", "--", ...paths];
}

export function payloadOf(refs) {
  const items = [];
  for (const ref of refs.slice(0, MAX_ATTACHMENTS)) {
    if (FILE_KINDS.has(ref.kind))
      items.push({
        kind: ref.kind,
        path: ref.path,
        thumb: ref.thumb ?? null,
        relative: ref.relative ?? null,
      });
    if (ref.kind === "pr") items.push({ kind: "link", url: ref.url, title: ref.title });
    if (ref.kind === "container") items.push({ kind: "text", text: ref.name });
  }
  return items;
}

function attachLabel(count) {
  if (count === 1) return "Attach to chat";
  return `Attach ${count} items to chat`;
}

function plural(count, one, many) {
  if (count === 1) return one;
  return many;
}

function fileEntries(refs) {
  const count = refs.length;
  const entries = [
    { id: "attach", label: attachLabel(count), group: 0 },
    { id: "open", label: "Open", group: 1 },
  ];
  if (refs.every((ref) => ref.kind === "image"))
    entries.push({ id: "preview", label: "Open in Preview", group: 1 });
  entries.push({ id: "reveal", label: "Reveal in Finder", group: 1 });
  entries.push({ id: "path", label: plural(count, "Copy path", "Copy paths"), group: 2 });
  if (refs.every((ref) => typeof ref.relative === "string")) {
    entries.push({
      id: "relative",
      label: plural(count, "Copy relative path", "Copy relative paths"),
      group: 2,
    });
  }
  return entries;
}

function prEntries(refs, hosts) {
  const count = refs.length;
  const entries = [{ id: "attach", label: attachLabel(count), group: 0 }];
  if (count === 1) {
    entries.push({
      id: "browser",
      label: "Open in browser",
      group: 1,
      disabled: browserTarget(refs[0].url, hosts) === null,
    });
  }
  entries.push({ id: "url", label: plural(count, "Copy URL", "Copy URLs"), group: 2 });
  return entries;
}

function containerEntries(refs) {
  const count = refs.length;
  return [
    { id: "name", label: plural(count, "Copy name", "Copy names"), group: 0 },
    {
      id: "attachName",
      label: plural(count, "Attach name to chat", "Attach names to chat"),
      group: 0,
    },
  ];
}

const ENTRY_BUILDERS = { files: fileEntries, pr: prEntries, container: containerEntries };

export function menuEntries(refs, { hosts = [] } = {}) {
  const family = familyOf(refs);
  if (family === null) return [];
  return ENTRY_BUILDERS[family](refs, hosts);
}

export function menuGroups(entries) {
  const groups = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.group === entry.group) last.entries.push(entry);
    if (last === undefined || last.group !== entry.group)
      groups.push({ group: entry.group, entries: [entry] });
  }
  return groups;
}

function launchPlan(mode, refs) {
  return [
    {
      type: "launch",
      mode,
      refs: refs.slice(0, MAX_LAUNCH),
      skipped: Math.max(0, refs.length - MAX_LAUNCH),
    },
  ];
}

function revealPlan(refs) {
  const argv = revealArgv(pathsOf(refs.slice(0, MAX_LAUNCH)));
  if (argv === null) return [{ type: "say", text: "That path cannot be opened." }];
  return [{ type: "exec", argv, skipped: Math.max(0, refs.length - MAX_LAUNCH) }];
}

const PLANS = {
  attach: (refs) => [
    {
      type: "attach",
      refs: refs.slice(0, MAX_ATTACHMENTS),
      dropped: Math.max(0, refs.length - MAX_ATTACHMENTS),
    },
  ],
  attachName: (refs) => [{ type: "attach", refs, dropped: 0 }],
  open: (refs) => launchPlan("open", refs),
  preview: (refs) => launchPlan("preview", refs),
  reveal: revealPlan,
  path: (refs) => [
    {
      type: "copy",
      text: pathsOf(refs).join("\n"),
      label: plural(refs.length, "Path copied", "Paths copied"),
    },
  ],
  relative: (refs) => [
    {
      type: "copy",
      text: refs.map((ref) => ref.relative).join("\n"),
      label: plural(refs.length, "Relative path copied", "Relative paths copied"),
    },
  ],
  url: (refs) => [
    {
      type: "copy",
      text: refs.map((ref) => ref.url).join("\n"),
      label: plural(refs.length, "URL copied", "URLs copied"),
    },
  ],
  name: (refs) => [
    {
      type: "copy",
      text: refs.map((ref) => ref.name).join("\n"),
      label: plural(refs.length, "Name copied", "Names copied"),
    },
  ],
};

function browserPlan(refs, hosts) {
  const target = browserTarget(refs[0]?.url, hosts);
  if (refs.length !== 1 || target === null)
    return [{ type: "say", text: "Only GitHub links open in the browser." }];
  return [{ type: "url", url: target }];
}

export function planAction(id, refs, { hosts = [] } = {}) {
  if (familyOf(refs) === null) return [];
  if (id === "browser") return browserPlan(refs, hosts);
  const plan = PLANS[id];
  if (plan === undefined) return [];
  return plan(refs);
}

export function ghostOf(refs) {
  const first = refs[0];
  return {
    label: first?.name ?? "",
    count: refs.length,
    kind: first?.kind ?? "file",
    path: first?.path ?? null,
  };
}
