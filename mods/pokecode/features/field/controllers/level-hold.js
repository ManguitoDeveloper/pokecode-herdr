export const SETTLE_MS = 300;
export const KEEP_MS = 600;
const NONE = Object.freeze([]);

export const sourceOf = (path) => path.replace(/\/\d+-\d+\.png$/, "");

const WALK_FILE = /\/(?:walk|idle)-(\d+)(@half)?\.webp$/;
const SLEEP_FILE = /\/sleep(@half)?\.webp$/;

export function stillOf(path) {
  if (WALK_FILE.test(path)) return path.replace(WALK_FILE, "/still-$1$2.png");
  return path.replace(SLEEP_FILE, "/sleep$1.png");
}

export function whole(path) {
  return { path, x: 0, y: 0, w: null, h: null };
}

export function createHold({ settleMs = SETTLE_MS, keepMs = KEEP_MS } = {}) {
  const slots = new Map();
  let sweptAt = 0;

  function evict(now) {
    if (now - sweptAt < keepMs) return;
    sweptAt = now;
    for (const [id, slot] of slots) if (now - slot.touched >= keepMs) slots.delete(id);
  }

  function slotOf(id) {
    if (!slots.has(id))
      slots.set(id, { zoom: null, source: null, until: 0, touched: 0, seen: new Map() });
    return slots.get(id);
  }

  function goneOf(id, chunks, zoom, now) {
    evict(now);
    const slot = slotOf(id);
    slot.touched = now;
    const source = sourceOf(chunks[0]?.path ?? "");
    if (slot.zoom !== null && (slot.zoom !== zoom || slot.source !== source))
      slot.until = now + settleMs;
    slot.zoom = zoom;
    slot.source = source;
    const current = new Set();
    for (const chunk of chunks) {
      current.add(chunk.path);
      slot.seen.delete(chunk.path);
      slot.seen.set(chunk.path, { chunk, at: now, zoom });
    }
    const gone = [];
    for (const [path, entry] of slot.seen) {
      if (current.has(path)) continue;
      if (now - entry.at >= keepMs) slot.seen.delete(path);
      else gone.push(entry);
    }
    if (now >= slot.until) return NONE;
    return gone;
  }

  function under(id, chunks, zoom, now) {
    return goneOf(id, chunks, zoom, now).map((entry) => entry.chunk);
  }

  function underImage(rel, path, zoom, now) {
    const gone = goneOf(rel, [whole(path)], zoom, now);
    if (gone.length === 0) return null;
    return { rel: stillOf(rel), zoom: gone[gone.length - 1].zoom };
  }

  return {
    under,
    underImage,
    expiry: (id) => slots.get(id)?.until ?? 0,
    size: () => slots.size,
  };
}
