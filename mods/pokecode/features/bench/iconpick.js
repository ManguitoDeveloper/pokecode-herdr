import { fileIconPath } from "../../shared/assets/assets.js";

const WRAPPED = /^__(.+)__$/;
const LEADING_MARK = /^[._-]/;

/** @public */
export function normaliseFolderName(name) {
  const lower = String(name ?? "").toLowerCase();
  const wrapped = WRAPPED.exec(lower);
  if (wrapped) return wrapped[1];
  return lower.replace(LEADING_MARK, "");
}

function pathRule(segments, table) {
  for (let count = segments.length; count >= 2; count -= 1) {
    const id = table[segments.slice(-count).join("/")];
    if (id) return id;
  }
  return null;
}

function longestExtension(name, table) {
  if (name.startsWith(".") && table[name]) return table[name];
  let dot = name.indexOf(".");
  while (dot >= 0) {
    const id = table[name.slice(dot + 1)];
    if (id) return id;
    dot = name.indexOf(".", dot + 1);
  }
  return null;
}

function fileIcon(segments, map) {
  const names = map.fileNames ?? {};
  const name = segments[segments.length - 1] ?? "";
  return (
    pathRule(segments, names) ??
    names[name] ??
    longestExtension(name, map.fileExtensions ?? {}) ??
    map.file
  );
}

function folderIcon(segments, map) {
  const names = map.folderNames ?? {};
  const name = segments[segments.length - 1] ?? "";
  return pathRule(segments, names) ?? names[name] ?? names[normaliseFolderName(name)] ?? null;
}

export function pickIcon(path, kind, open, map) {
  const segments = String(path ?? "")
    .toLowerCase()
    .split("/")
    .filter(Boolean);
  if (kind !== "folder") return fileIcon(segments, map);
  const id = folderIcon(segments, map);
  if (id === null) return open ? (map.folderOpen ?? `${map.folder}-open`) : map.folder;
  return open ? `${id}-open` : id;
}

export function iconPath(id, map) {
  const file = map.paths?.[id] ?? map.paths?.[map.file];
  if (file === undefined) return null;
  return fileIconPath(file);
}
