import { mentionedImages } from "../../../composer/components/attach/attach.model.js";
import { isSafePath } from "../../../bench/refs.js";

const IMAGE_EXTENSIONS = Object.freeze(["png", "jpg", "jpeg", "gif", "webp", "heic"]);
export const MAX_REFS = 12;
export const MAX_SCAN_CHARS = 40000;
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const TOOL_IMAGE_NAMES = Object.freeze(["Read", "Write"]);

const textOr = (value) => (typeof value === "string" ? value : "");

export const GRID = Object.freeze({
  gap: 4,
  maxHeight: 240,
  minSide: 96,
  floor: 96,
  wide: 0.6,
  tall: 0.66,
  shallow: 0.75,
});
export const THUMB_EDGE = 720;
export const VIEW_EDGE = 1600;

const EXT = "(?:png|jpe?g|gif|webp|heic)";
const IMAGE_NAME = new RegExp(`\\.${EXT}$`, "i");
const MARKDOWN_IMAGE = /!\[[^\]\n]*\]\(\s*<?([^)\n<>]+?)>?(?:\s+"[^"\n]*")?\s*\)/g;
const QUOTED = new RegExp(`(["'\`])((?:~|/|file://)[^\\n"'\`]*?\\.${EXT})\\1`, "gi");
const BARE = new RegExp(
  `(?<![\\w/.~:-])((?:~|file://)?/[^\\s"'\`<>()\\[\\]{}|]*?\\.${EXT})(?![\\w/-]|\\.\\w)`,
  "gi"
);
const REMOTE = new RegExp(
  `https?://[^\\s<>"'\`)\\]]+?\\.${EXT}(?:\\?[^\\s<>"'\`)\\]]*)?(?![\\w/-]|\\.\\w)`,
  "gi"
);
const WEB_URL = /^https?:\/\/[^\s/]+/i;
const FENCE = /^\s*(?:```|~~~)/;
const SYSTEM_LINKS = [
  ["/tmp", "/private/tmp"],
  ["/var", "/private/var"],
];
const OWNER_ROOTS = ["/private/tmp/", "/private/var/folders/"];
const FALLBACK_ASPECT = Object.freeze({ width: 4, height: 3 });
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);
const GALLERY_CHORDS = Object.freeze({ escape: "close", left: "prev", right: "next" });

const ascii = (bytes, from, to) => String.fromCharCode(...bytes.slice(from, to));

function startsWith(bytes, signature) {
  return signature.every((value, at) => bytes[at] === value);
}

export function isImageName(path) {
  return IMAGE_NAME.test(String(path ?? ""));
}

export function baseName(path) {
  return String(path).slice(String(path).lastIndexOf("/") + 1);
}

export function sniffImage(bytes) {
  if (!Array.isArray(bytes) || bytes.length < 12) return null;
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpg";
  if (ascii(bytes, 0, 4) === "GIF8" && ascii(bytes, 5, 6) === "a") return "gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "webp";
  if (ascii(bytes, 4, 8) === "ftyp" && HEIC_BRANDS.has(ascii(bytes, 8, 12))) return "heic";
  return null;
}

function decoded(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

function localPart(raw) {
  const text = String(raw ?? "").trim();
  if (!text.startsWith("file://")) return text;
  const rest = text.slice("file://".length).replace(/^localhost(?=\/)/, "");
  if (!rest.startsWith("/")) return null;
  return decoded(rest);
}

function squash(path) {
  const parts = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    if (part !== "..") parts.push(part);
  }
  return `/${parts.join("/")}`;
}

function canonical(path) {
  for (const [from, to] of SYSTEM_LINKS) {
    if (path === from || path.startsWith(`${from}/`)) return `${to}${path.slice(from.length)}`;
  }
  return path;
}

export function resolvePath(raw, { home, cwd = null }) {
  const text = localPart(raw);
  if (text === null || text === "") return null;
  let absolute = text;
  if (text === "~" || text.startsWith("~/")) absolute = `${home}${text.slice(1)}`;
  if (!absolute.startsWith("/")) {
    if (cwd === null || !cwd.startsWith("/")) return null;
    absolute = `${cwd}/${absolute}`;
  }
  const path = canonical(squash(absolute));
  if (!isSafePath(path)) return null;
  return path;
}

export function resolveRef(raw, ctx) {
  const path = resolvePath(raw, ctx);
  if (path === null || !isImageName(path)) return null;
  return path;
}

export function ownerPath(path, home) {
  if (typeof path !== "string" || !path.startsWith("/")) return false;
  return [`${home}/`, ...OWNER_ROOTS].some(
    (root) => path.startsWith(root) && path.length > root.length
  );
}

export function proseLines(text) {
  const kept = [];
  let fenced = false;
  for (const line of String(text ?? "")
    .slice(0, MAX_SCAN_CHARS)
    .split("\n")) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced) kept.push(line);
  }
  return kept.join("\n");
}

function found(pattern, text, group, kind) {
  return [...text.matchAll(pattern)].map((match) => ({ at: match.index, raw: match[group], kind }));
}

function remoteLabel(url) {
  const withoutQuery = url.split(/[?#]/)[0];
  const host = /^https?:\/\/([^/]+)/i.exec(url)?.[1] ?? "";
  const cut = withoutQuery === url ? "" : "?…";
  return `${host}/…/${baseName(withoutQuery)}${cut}`;
}

function candidates(text) {
  return [
    ...found(MARKDOWN_IMAGE, text, 1, "markdown"),
    ...found(QUOTED, text, 2, "path"),
    ...found(BARE, text, 1, "path"),
    ...found(REMOTE, text, 0, "remote"),
  ].sort((a, b) => a.at - b.at);
}

function remoteTarget(entry) {
  if (entry.kind === "remote") return entry.raw.trim();
  if (entry.kind === "markdown" && WEB_URL.test(entry.raw.trim())) return entry.raw.trim();
  return null;
}

function foreignScheme(entry) {
  return (
    entry.kind === "markdown" &&
    /^[a-z][a-z0-9+.-]*:/i.test(entry.raw.trim()) &&
    !entry.raw.trim().startsWith("file://")
  );
}

export function textRefs(text, { home, cwd = null }) {
  const paths = [];
  const links = [];
  for (const entry of candidates(proseLines(text))) {
    if (paths.length + links.length >= MAX_REFS) break;
    const url = remoteTarget(entry);
    if (url !== null) {
      if (!links.some((link) => link.url === url)) links.push({ url, label: remoteLabel(url) });
      continue;
    }
    if (foreignScheme(entry)) continue;
    const path = resolveRef(entry.raw, { home, cwd: entry.kind === "markdown" ? cwd : null });
    if (path !== null && ownerPath(path, home) && !paths.includes(path)) paths.push(path);
  }
  return { paths, links };
}

export function mentionTarget(path, cwd) {
  const prefix = `${cwd}/`;
  if (cwd && path.startsWith(`${prefix}~/`)) return path.slice(prefix.length);
  return path;
}

function userPaths(item, { home, cwd }) {
  const mentioned = mentionedImages(textOr(item.text), cwd ?? "").map((entry) =>
    resolveRef(mentionTarget(entry.path, cwd), { home, cwd })
  );
  return mentioned.filter((path) => path !== null && ownerPath(path, home));
}

function toolPath(item, { home, cwd }) {
  if (!TOOL_IMAGE_NAMES.includes(item.name)) return [];
  const path = resolveRef(textOr(item.input?.file_path), { home, cwd });
  if (path === null || !ownerPath(path, home)) return [];
  return [path];
}

function unique(list) {
  return [...new Set(list)].slice(0, MAX_REFS);
}

export function itemRefs(item, ctx) {
  if (item?.type === "user") {
    const { paths, links } = textRefs(textOr(item.text), ctx);
    const inline = Array.isArray(item.images) ? item.images.length : 0;
    return { paths: unique([...userPaths(item, ctx), ...paths]), links, inline };
  }
  if (item?.type === "text" && item.open !== true) {
    const { paths, links } = textRefs(textOr(item.md), ctx);
    return { paths, links, inline: 0 };
  }
  if (item?.type === "tool") return { paths: toolPath(item, ctx), links: [], inline: 0 };
  return { paths: [], links: [], inline: 0 };
}

export function wantsMedia(item) {
  if (item?.type === "user") return true;
  if (item?.type === "text") return item.open !== true;
  return item?.type === "tool";
}

export function refSignature(item) {
  if (item.type === "user") return `${item.text?.length ?? 0}:${item.images?.length ?? 0}`;
  if (item.type === "text") return `${item.md?.length ?? 0}`;
  return textOr(item.input?.file_path);
}

function blobPath(dir, image) {
  return `${dir}/${image.hash}.${image.ext}`;
}

export function parseScan(stdout, dir) {
  let data = null;
  try {
    data = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (
    data === null ||
    typeof data !== "object" ||
    !Number.isInteger(data.next) ||
    !Array.isArray(data.found)
  )
    return null;
  const lines = data.found
    .filter((entry) => typeof entry?.id === "string" && Array.isArray(entry.images))
    .map((entry) => ({
      id: entry.id,
      at: Number.isFinite(entry.at) ? entry.at : null,
      tool: typeof entry.tool === "string" ? entry.tool : null,
      images: entry.images
        .filter(
          (image) => /^[0-9a-f]{32}$/.test(image?.hash) && IMAGE_EXTENSIONS.includes(image.ext)
        )
        .map((image) => ({ ...image, path: blobPath(dir, image) })),
    }))
    .filter((entry) => entry.images.length > 0);
  return { next: data.next, size: Number.isInteger(data.size) ? data.size : data.next, lines };
}

export const SETTLE_MS = 4000;

export function freshIndex() {
  return {
    offset: 0,
    byId: new Map(),
    byTool: new Map(),
    users: [],
    covered: -Infinity,
    scanning: false,
    startedAt: -Infinity,
  };
}

export function mergeScan(index, scan, startedAt) {
  index.offset = scan.next;
  index.covered = startedAt;
  for (const line of scan.lines) {
    if (line.tool !== null) index.byTool.set(line.tool, line.images);
    if (line.tool === null && !index.byId.has(line.id)) {
      index.byId.set(line.id, line.images);
      index.users.push({ id: line.id, at: line.at, images: line.images });
    }
  }
  return index;
}

function doneAt(item) {
  const at = Number.isFinite(item.at) ? item.at : 0;
  if (item.type === "tool" && Number.isFinite(item.ms)) return at + item.ms;
  return at;
}

export function settled(index, item) {
  return index.covered > doneAt(item) + SETTLE_MS;
}

export function wantsScan(item) {
  if (item?.type === "user") return Array.isArray(item.images) && item.images.length > 0;
  return item?.type === "tool" && item.running === false && item.error !== true && !item.output;
}

export const MATCH_WINDOW_MS = 10000;

export function imagesFor(index, item, claimed = new Set()) {
  if (item.type === "tool") return index.byTool.get(item.id) ?? null;
  const direct = index.byId.get(item.id);
  if (direct !== undefined) return direct;
  const count = Array.isArray(item.images) ? item.images.length : 0;
  if (count === 0 || !Number.isFinite(item.at)) return null;
  const near = index.users
    .filter(
      (line) =>
        !claimed.has(line.id) &&
        line.at !== null &&
        line.images.length === count &&
        Math.abs(line.at - item.at) <= MATCH_WINDOW_MS
    )
    .sort((a, b) => Math.abs(a.at - item.at) - Math.abs(b.at - item.at));
  if (near.length === 0) return null;
  claimed.add(near[0].id);
  return near[0].images;
}

export function transcriptOf({ terminal = null, meta = null, home }) {
  const ref = terminal?.ref ?? null;
  if (typeof ref?.transcript === "string" && ref.transcript !== "")
    return { path: ref.transcript, cwd: ref.cwd ?? null };
  const session = meta?.session;
  const cwd = meta?.cwd;
  if (
    typeof session !== "string" ||
    typeof cwd !== "string" ||
    !/^[A-Za-z0-9_-]{1,80}$/.test(session)
  )
    return { path: null, cwd: cwd ?? null };
  return {
    path: `${home}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}/${session}.jsonl`,
    cwd,
  };
}

function drawable(source) {
  return (
    Number.isFinite(source?.width) &&
    Number.isFinite(source?.height) &&
    source.width > 0 &&
    source.height > 0
  );
}

export function fitSize(source, { maxWidth, maxHeight = GRID.maxHeight, minSide = GRID.minSide }) {
  let { width, height } = FALLBACK_ASPECT;
  if (drawable(source)) ({ width, height } = source);
  const limit = Math.max(1, maxWidth);
  const shrink = Math.min(1, limit / width, maxHeight / height);
  const grow = Math.max(1, minSide / (Math.min(width, height) * shrink));
  const scale = shrink * grow;
  return {
    width: Math.round(Math.min(width * scale, limit)),
    height: Math.round(Math.min(height * scale, maxHeight)),
  };
}

export function coverBox(tile, source) {
  const aspect = drawable(source) ? source : FALLBACK_ASPECT;
  const scale = Math.max(tile.width / aspect.width, tile.height / aspect.height);
  const width = Math.round(aspect.width * scale);
  const height = Math.round(aspect.height * scale);
  return {
    width,
    height,
    left: Math.round((tile.width - width) / 2),
    top: Math.round((tile.height - height) / 2),
  };
}

function spans(total, parts, gap) {
  const room = total - gap * (parts - 1);
  const edges = Array.from({ length: parts + 1 }, (_, at) => Math.round((room * at) / parts));
  return Array.from({ length: parts }, (_, at) => ({
    start: edges[at] + gap * at,
    size: edges[at + 1] - edges[at],
  }));
}

const LAYOUTS = Object.freeze({
  2: [{ cols: 2, ratio: 1 }],
  3: [
    { cols: 1, ratio: 0.5 },
    { cols: 2, ratio: GRID.shallow },
  ],
  4: [
    { cols: 2, ratio: GRID.shallow },
    { cols: 2, ratio: GRID.shallow },
  ],
  5: [
    { cols: 2, ratio: GRID.shallow },
    { cols: 3, ratio: 1 },
  ],
  6: [
    { cols: 3, ratio: 1 },
    { cols: 3, ratio: 1 },
  ],
});

export function gridLayout(count, width, { source = null, gap = GRID.gap } = {}) {
  const total = Math.max(0, Math.floor(count));
  const room = Math.max(GRID.floor, Math.round(width));
  if (total === 0) return { width: 0, height: 0, tiles: [] };
  if (total === 1) {
    const size = fitSize(source, { maxWidth: room });
    return { ...size, tiles: [{ index: 0, left: 0, top: 0, ...size, more: 0 }] };
  }
  const tiles = [];
  let top = 0;
  for (const row of LAYOUTS[Math.min(total, 6)]) {
    const side = (room - gap * (row.cols - 1)) / row.cols;
    const height = Math.round(side * row.ratio);
    for (const column of spans(room, row.cols, gap))
      tiles.push({
        index: tiles.length,
        left: column.start,
        top,
        width: column.size,
        height,
        more: 0,
      });
    top += height + gap;
  }
  if (total > 6) tiles[5] = { ...tiles[5], more: total - 5 };
  return { width: room, height: top - gap, tiles };
}

function readyTile(tile) {
  return tile?.status === "ready";
}

export function openGallery(tiles, id) {
  const items = tiles.filter(readyTile);
  const index = items.findIndex((tile) => tile.id === id);
  if (index < 0) return null;
  return { items, index, origin: id };
}

export function stepGallery(state, delta) {
  const count = state.items.length;
  if (count === 0) return state;
  const index = (((state.index + delta) % count) + count) % count;
  if (index === state.index) return state;
  return { ...state, index };
}

export function galleryChord(event) {
  const chord = event?.keystroke ?? event?.key;
  return GALLERY_CHORDS[chord] ?? null;
}

export function counterText(state) {
  return `${state.index + 1} / ${state.items.length}`;
}

export function stageBox(rect, { band, footer, pad, arrow }) {
  const width = Math.max(1, Math.round(rect.width - pad * 2 - arrow * 2));
  const height = Math.max(1, Math.round(rect.height - band - footer - pad * 2));
  return { width, height };
}

export function viewerSize(source, box, maxScale = 1) {
  if (!drawable(source)) return { width: box.width, height: box.height };
  const scale = Math.min(maxScale, box.width / source.width, box.height / source.height);
  return {
    width: Math.max(1, Math.round(source.width * scale)),
    height: Math.max(1, Math.round(source.height * scale)),
  };
}
