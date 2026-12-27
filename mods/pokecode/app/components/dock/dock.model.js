import { NO_INSETS, frameInsets } from "../../../shared/ui/frames/frames.js";
import { clampChatWidth } from "../../../shared/ui/glass.js";
import { isGame } from "../../../shared/ui/style-kit.js";
import { CLASSIC_METRICS } from "../../../shared/ui/frames/utils/tag-fit.js";
import { SIZES } from "../../../shared/theme/tokens.js";

export const DOCK_KEY = "pokecode.dock";
export const PIECE_IDS = Object.freeze({
  head: "dockhead",
  left: "dockl",
  right: "dockr",
  foot: "dockfoot",
});
export const PIECES = Object.freeze(Object.keys(PIECE_IDS));

const PLAIN_EDGE = Object.freeze({ left: 1, top: 0, right: 1, bottom: 0 });
const KINDS = new Set(["claude", "shell"]);

export function dockInsets(style, frame) {
  if (isGame(style)) return frameInsets(frame);
  return PLAIN_EDGE;
}

export function dockGeometry({ style, frame, chatWidth, window, left = 0 }) {
  const insets = dockInsets(style, frame);
  const width = clampChatWidth(chatWidth, { width: window.width });
  const height = Math.max(0, window.height - 2 * SIZES.margin);
  const head = insets.top + SIZES.chat.tabs + SIZES.chat.context + SIZES.band;
  const foot = insets.bottom + SIZES.band;
  return { insets, width, height, head, foot, left };
}

export function dockSizes(geo) {
  return {
    [PIECE_IDS.head]: geo.head + SIZES.margin,
    [PIECE_IDS.foot]: geo.foot + SIZES.margin,
    [PIECE_IDS.left]: geo.insets.left + SIZES.margin,
    [PIECE_IDS.right]: geo.insets.right + SIZES.margin,
  };
}

export function pieceOrigin(piece, geo) {
  const origins = {
    head: { left: -SIZES.margin, top: -SIZES.margin },
    left: { left: -SIZES.margin, top: geo.head },
    right: { left: geo.width - geo.insets.right, top: geo.head },
    foot: { left: -SIZES.margin, top: geo.height - geo.foot },
  };
  return origins[piece] ?? { left: 0, top: 0 };
}

export function pieceWindowOrigin(piece, geo) {
  const origin = pieceOrigin(piece, geo);
  return { left: geo.left + SIZES.margin + origin.left, top: SIZES.margin + origin.top };
}

function numberOf(value, fallback) {
  if (Number.isFinite(value) && value >= 0) return value;
  return fallback;
}

function geoOf(value) {
  if (value === null || typeof value !== "object") return null;
  const insets = value.insets ?? NO_INSETS;
  return {
    insets: {
      left: numberOf(insets.left, 0),
      top: numberOf(insets.top, 0),
      right: numberOf(insets.right, 0),
      bottom: numberOf(insets.bottom, 0),
    },
    width: numberOf(value.width, 0),
    height: numberOf(value.height, 0),
    head: numberOf(value.head, 0),
    foot: numberOf(value.foot, 0),
    left: numberOf(value.left, 0),
  };
}

function boxOf(value) {
  if (value === null || typeof value !== "object" || typeof value.url !== "string") return null;
  const { left, top, width, height } = value;
  if (![left, top, width, height].every(Number.isFinite)) return null;
  return { url: value.url, left, top, width, height };
}

function boxesOf(value) {
  if (!Array.isArray(value)) return [];
  return value.map(boxOf).filter((box) => box !== null);
}

function reachOf(value) {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(Number.isFinite)) return null;
  return value;
}

function layersOf(value) {
  if (!Array.isArray(value) || !value.every((url) => typeof url === "string")) return null;
  return value;
}

const SOLID = new Set(["creature", "trainer", "fx"]);

function actorOf(value) {
  if (value === null || typeof value !== "object") return null;
  const reach = reachOf(value.reach);
  if (reach === null || !Number.isFinite(value.left) || !Number.isFinite(value.top)) return null;
  if (value.kind === "image") {
    const box = boxOf(value);
    if (box === null) return null;
    return { ...box, kind: "image", y: value.y, reach };
  }
  if (!SOLID.has(value.kind)) return null;
  const layers = layersOf(value.layers);
  const sizes =
    value.kind === "fx" ? [value.width, value.height] : [value.width, value.height, value.lift];
  if (layers === null || typeof value.key !== "string" || !sizes.every(Number.isFinite))
    return null;
  return { ...value, layers, reach, policy: value.policy ?? null };
}

function labelOf(value) {
  if (value === null || typeof value !== "object") return null;
  const reach = reachOf(value.reach);
  if (
    reach === null ||
    typeof value.key !== "string" ||
    !Number.isFinite(value.left) ||
    !Number.isFinite(value.top)
  )
    return null;
  return {
    ...value,
    reach,
    policy: value.policy ?? null,
    stack: value.stack ?? null,
    note: value.note ?? null,
  };
}

function listOf(value, read) {
  if (!Array.isArray(value)) return [];
  return value.map(read).filter((item) => item !== null);
}

export function readWorld(value) {
  if (value === null || typeof value !== "object" || !Array.isArray(value.field)) return null;
  const { x, y, width, height } = value;
  if (![x, y, width, height].every(Number.isFinite)) return null;
  const paint = value.paint ?? {};
  return {
    x,
    y,
    width,
    height,
    bare: value.bare === true,
    policy: value.policy ?? null,
    field: boxesOf(value.field),
    water: boxesOf(value.water),
    ground: boxesOf(value.ground),
    over: Array.isArray(value.over) ? boxesOf(value.over) : null,
    actors: listOf(value.actors, actorOf),
    labels: listOf(value.labels, labelOf),
    paint: {
      zoom: Number.isFinite(paint.zoom) ? paint.zoom : 1,
      reduced: paint.reduced === true,
      fonts: paint.fonts ?? null,
      metrics: paint.metrics ?? CLASSIC_METRICS,
    },
  };
}

export function pieceBox(piece, geo) {
  const { left, top } = pieceWindowOrigin(piece, geo);
  const wide = geo.width + 2 * SIZES.margin;
  const mid = Math.max(0, geo.height - geo.head - geo.foot);
  const sizes = {
    head: { width: wide, height: geo.head + SIZES.margin },
    foot: { width: wide, height: geo.foot + SIZES.margin },
    left: { width: geo.insets.left + SIZES.margin, height: mid },
    right: { width: geo.insets.right + SIZES.margin, height: mid },
  };
  return { left, top, ...(sizes[piece] ?? { width: 0, height: 0 }) };
}

export function reachesRect(reach, stage, rect) {
  const [left, top, right, bottom] = reach;
  return (
    left + stage.x < rect.left + rect.width &&
    right + stage.x > rect.left &&
    top + stage.y < rect.top + rect.height &&
    bottom + stage.y > rect.top
  );
}

function factsOf(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (entry) => entry !== null && typeof entry === "object" && typeof entry.text === "string"
    )
    .map((entry) => ({
      id: String(entry.id ?? entry.text),
      text: entry.text,
      added: entry.added,
      removed: entry.removed,
    }));
}

export function readDock(value) {
  if (value === null || typeof value !== "object") return null;
  const geo = geoOf(value.geo);
  if (geo === null || value.look === null || typeof value.look !== "object") return null;
  return {
    look: value.look,
    geo,
    kind: KINDS.has(value.kind) ? value.kind : "shell",
    page: typeof value.page === "string" ? value.page : "chat",
    chips: Array.isArray(value.tabs) ? value.tabs : [],
    crumb: value.crumb ?? undefined,
    ask: value.ask === true,
    facts: factsOf(value.facts),
    world: readWorld(value.world),
  };
}

export function footerEntries(model) {
  if (model.kind === "claude") return [{ keys: ["⌘", "L"], label: "Chat" }];
  if (model.ask) return [{ keys: ["⌘", "⏎"], label: "Ask Claude" }];
  return [];
}
