const NAME = /^(.+)\.(start|done|desc|say|stop)\.json$/;
const FIXED = new Set(["done", "desc"]);

export function runDone(start, done, gap) {
  return !(start && start.started > done.ended + gap);
}

function parsed(name) {
  const match = NAME.exec(name);
  return match ? { name, key: match[1], kind: match[2] } : null;
}

export async function readParts(names, read, cache, gap) {
  const known = names.map(parsed).filter((item) => item !== null);
  const items = known.filter((item) => item.kind !== "stop");
  const stopped = new Set(known.filter((item) => item.kind === "stop").map((item) => item.key));
  const present = new Set(items.map((item) => item.name));
  for (const name of [...cache.keys()]) {
    if (!present.has(name)) cache.delete(name);
  }
  const parts = new Map();
  const holdable = (item, data) =>
    item.kind === "desc" ||
    (item.kind === "done" && runDone(parts.get(item.key)?.start, data, gap));
  const stale = (item, kept) =>
    item.kind === "done" && stopped.has(item.key) && kept.stopped !== true;
  const load = (item) => {
    const kept = cache.get(item.name);
    const held = kept !== undefined && !stale(item, kept) && holdable(item, kept);
    return held ? kept : read(item.name);
  };
  const pass = async (batch) => {
    const loaded = await Promise.all(batch.map(load));
    batch.forEach((item, at) => {
      const data = loaded[at];
      if (data !== null && holdable(item, data)) cache.set(item.name, data);
      else cache.delete(item.name);
      if (data !== null) parts.set(item.key, { ...parts.get(item.key), [item.kind]: data });
    });
  };
  await pass(items.filter((item) => !FIXED.has(item.kind)));
  await pass(items.filter((item) => FIXED.has(item.kind)));
  return parts;
}
