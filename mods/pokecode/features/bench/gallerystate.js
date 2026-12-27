import { BENCH_CACHE } from "./benchmodel.js";
import { BOX_SIZE, buildBoxes, filterItems } from "./gallerymodel.js";

export const TILE_WIDTH = 112;
export const TILE_HEIGHT = 84;
export const TILE_GAP = 8;
const MAX_COLUMNS = 6;
export const THUMB_SIZE = 224;
const ATTACH_LAYOUT = "pokecode";
export const STORAGE_KEY = "pokecode-bench.gallery";
const THUMB_URL_DIR = `${BENCH_CACHE}/thumbs`;

export const POCKETS = [
  { id: "all", label: "All" },
  { id: "screenshots", label: "Screenshots" },
  { id: "downloads", label: "Downloads" },
];

const KEY_COMMANDS = {
  left: "left",
  right: "right",
  up: "up",
  down: "down",
  enter: "open",
  "[": "box-prev",
  "]": "box-next",
  a: "attach",
  c: "copy-image",
  p: "copy-path",
};

const SHIFT_COMMANDS = {
  left: "extend-left",
  right: "extend-right",
  up: "extend-up",
  down: "extend-down",
};

export const EXTEND_STEPS = {
  "extend-left": "left",
  "extend-right": "right",
  "extend-up": "up",
  "extend-down": "down",
};

const TIME_FORMAT = { hour: "numeric", minute: "2-digit" };

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function lengthOf(boxes, box) {
  return boxes[box]?.items.length ?? 0;
}

export function columnsFor(width) {
  if (!Number.isFinite(width)) return MAX_COLUMNS;
  return clamp(Math.floor((width + TILE_GAP) / (TILE_WIDTH + TILE_GAP)), 1, MAX_COLUMNS);
}

export function commandFor(event) {
  const held = event?.modifiers;
  if (!held || held.control || held.alt || held.function) return null;
  if (held.platform && held.shift) return null;
  if (held.platform && event.key === "a") return "select-all";
  if (held.platform) return null;
  if (held.shift) return SHIFT_COMMANDS[event.key] ?? null;
  if (event.key === "escape") return "clear";
  return KEY_COMMANDS[event.key] ?? null;
}

export function pocketCounts(items, query) {
  const counts = {};
  for (const pocket of POCKETS)
    counts[pocket.id] = filterItems(items, { source: pocket.id, query }).length;
  return counts;
}

export function boxesFor(items, { source, query }, now = Date.now(), size = BOX_SIZE) {
  return buildBoxes(filterItems(items, { source, query }), size, now);
}

export function locate(boxes, path) {
  for (const box of boxes) {
    const index = box.items.findIndex((item) => item.path === path);
    if (index >= 0) return { box: box.number - 1, index };
  }
  return null;
}

export function clampFocus(boxes, focus) {
  if (boxes.length === 0) return { box: 0, index: 0 };
  const box = clamp(focus.box, 0, boxes.length - 1);
  return { box, index: clamp(focus.index, 0, lengthOf(boxes, box) - 1) };
}

export function itemAt(boxes, focus) {
  return boxes[focus.box]?.items[focus.index] ?? null;
}

const STEPS = {
  left: (boxes, focus) => {
    if (focus.index > 0) return { box: focus.box, index: focus.index - 1 };
    if (focus.box === 0) return focus;
    return { box: focus.box - 1, index: lengthOf(boxes, focus.box - 1) - 1 };
  },
  right: (boxes, focus) => {
    if (focus.index < lengthOf(boxes, focus.box) - 1)
      return { box: focus.box, index: focus.index + 1 };
    if (focus.box >= boxes.length - 1) return focus;
    return { box: focus.box + 1, index: 0 };
  },
  up: (_boxes, focus, columns) => {
    if (focus.index < columns) return focus;
    return { box: focus.box, index: focus.index - columns };
  },
  down: (boxes, focus, columns) => {
    const length = lengthOf(boxes, focus.box);
    if (focus.index + columns < length) return { box: focus.box, index: focus.index + columns };
    const lastRow = Math.floor((length - 1) / columns);
    if (Math.floor(focus.index / columns) >= lastRow) return focus;
    return { box: focus.box, index: length - 1 };
  },
  "box-prev": (_boxes, focus) => ({ box: focus.box - 1, index: focus.index }),
  "box-next": (_boxes, focus) => ({ box: focus.box + 1, index: focus.index }),
};

export function navigate(boxes, focus, command, columns) {
  const step = STEPS[command];
  if (!step) return focus;
  return clampFocus(boxes, step(boxes, focus, columns));
}

export function thumbName(key) {
  return `${key}.png`;
}

export function thumbUrl(key) {
  return `${THUMB_URL_DIR}/${thumbName(key)}`;
}

export function readyKeys(entries) {
  const keys = new Set();
  for (const entry of entries) {
    const match = /\/([0-9a-f]{8})\.png$/.exec(entry.path);
    if (match) keys.add(match[1]);
  }
  return keys;
}

export function canAttach(layout) {
  return layout === ATTACH_LAYOUT;
}

export function actionLabels(count) {
  if (count > 1)
    return { attach: `Add ${count} to chat`, path: "Copy paths", copied: "Paths copied" };
  return { attach: "Add to chat", path: "Copy path", copied: "Path copied" };
}

export function infoOf(items) {
  if (items.length === 1)
    return {
      meta: `${sizeLabel(items[0].size)} · ${clockLabel(items[0].mtime)}`,
      name: items[0].name,
    };
  const total = items.reduce((sum, item) => sum + item.size, 0);
  return { meta: `${items.length} selected`, name: sizeLabel(total) };
}

/** @public */
export function clockLabel(time, locale = undefined) {
  return new Date(time).toLocaleTimeString(locale, TIME_FORMAT);
}

/** @public */
export function sizeLabel(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function restore(text) {
  const state = { source: "all", query: "", box: 0 };
  if (typeof text !== "string") return state;
  let value = null;
  try {
    value = JSON.parse(text);
  } catch {
    return state;
  }
  if (!value || typeof value !== "object") return state;
  if (POCKETS.some((pocket) => pocket.id === value.source)) state.source = value.source;
  if (typeof value.query === "string") state.query = value.query.slice(0, 200);
  if (Number.isInteger(value.box) && value.box >= 0) state.box = value.box;
  return state;
}

export function persisted({ source, query, box }) {
  return JSON.stringify({ source, query, box });
}
