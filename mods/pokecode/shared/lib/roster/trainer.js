import { hashOf } from "../../utils/hash.js";

const ROOT = "trainer";
const PORTRAIT = "portrait.png";
const POOLS = new WeakMap();

export function isTrainer(roster, id) {
  return Object.prototype.hasOwnProperty.call(roster ?? {}, id);
}

export function resolveTrainer(aliases, id) {
  return Object.prototype.hasOwnProperty.call(aliases ?? {}, id) ? aliases[id] : id;
}

export function walkers(manifest) {
  const roster = manifest?.trainer?.roster;
  if (!roster) return [];
  if (!POOLS.has(roster))
    POOLS.set(
      roster,
      Object.keys(roster).filter((id) => roster[id].walker)
    );
  return POOLS.get(roster);
}

export function trainerAssignment(variants, keys) {
  const taken = new Set();
  const assigned = new Map();
  if (!variants || variants.length === 0) return assigned;
  const order = [...keys].sort((a, b) => hashOf(a) - hashOf(b) || a.localeCompare(b));
  for (const key of order) {
    const start = hashOf(key) % variants.length;
    const free = variants
      .map((_, offset) => (start + offset) % variants.length)
      .find((at) => !taken.has(at));
    const chosen = free ?? start;
    taken.add(chosen);
    assigned.set(key, variants[chosen]);
  }
  return assigned;
}

export function trainerVariant(variants, keys, key, chosen = null, roster = null) {
  const pool = variants ?? [];
  const picked = pool.includes(chosen) || isTrainer(roster, chosen);
  if (pool.length === 0 && !picked) return null;
  const order = [...keys];
  if (!picked) return trainerAssignment(pool, order).get(key) ?? null;
  if (key === order[0]) return chosen;
  const others = pool.filter((id) => id !== chosen);
  if (others.length === 0) return pool.length === 0 ? null : chosen;
  return trainerAssignment(others, order.slice(1)).get(key) ?? null;
}

function pickOf(manifest, keys, key, chosen) {
  return trainerVariant(walkers(manifest), keys, key, chosen, manifest?.trainer?.roster);
}

export function trainerFolder(manifest, keys, key, chosen = null) {
  const variant = pickOf(manifest, keys, key, chosen);
  return variant ? `${ROOT}/${variant}` : ROOT;
}

export function trainerSprite(manifest, keys, key, chosen = null) {
  const entry = manifest?.trainer;
  if (!entry) return null;
  const variant = pickOf(manifest, keys, key, chosen);
  const listed = entry.roster?.[variant];
  if (listed?.walker)
    return { folder: `${ROOT}/${variant}`, size: listed.size, anchor: listed.anchor };
  return { folder: ROOT, size: entry.size, anchor: entry.anchor };
}

export function trainerPortrait(manifest, keys, key, chosen = null) {
  const variant = pickOf(manifest, keys, key, chosen);
  const size = manifest?.trainer?.roster?.[variant]?.portrait;
  if (!size) return null;
  return { file: `${ROOT}/${variant}/${PORTRAIT}`, size };
}

function containedIcon(id, file, [width, height], box) {
  const scale = Math.min(box / width, box / height);
  const fitted = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
  return {
    id,
    file,
    width: fitted[0],
    height: fitted[1],
    left: Math.round((box - fitted[0]) / 2),
    top: Math.round((box - fitted[1]) / 2),
  };
}

export function trainerIcon(manifest, id, box) {
  const listed = manifest?.trainer?.roster?.[id];
  if (!listed) return null;
  if (listed.walker) return containedIcon(id, `${ROOT}/${id}/still-0@half.png`, listed.size, box);
  return containedIcon(id, `${ROOT}/${id}/${PORTRAIT}`, listed.portrait, box);
}
