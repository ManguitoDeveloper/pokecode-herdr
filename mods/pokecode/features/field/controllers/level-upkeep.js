const MARK_MS = 3_600_000;
const TOUCH_TIMEOUT_MS = 3_000;

export function touchWith(exec) {
  return (dirs) =>
    exec("/usr/bin/touch", ["-c", ...dirs], { timeout: TOUCH_TIMEOUT_MS }).catch(() => false);
}

function filesOf(entry, dir) {
  if (entry.spec.kind !== "scale") return [entry.probe];
  const { cols, rows } = entry.index;
  const chunks = [];
  for (let c = 0; c < cols; c += 1)
    for (let r = 0; r < rows; r += 1) chunks.push(`${dir}/${c}-${r}.png`);
  return [entry.probe, ...chunks];
}

/**
 * @param {{
 *   present: (rel: string) => Promise<boolean>,
 *   mark: (dirs: string[]) => any,
 *   absolute: (rel: string) => string,
 *   now: () => number,
 *   gone: (entry: any) => void,
 *   lost: (reason: string) => void,
 * }} host
 */
export function createUpkeep({ present, mark, absolute, now, gone, lost }) {
  let epoch = 0;
  let seen = null;
  const waiting = new Set();
  const shown = new Set();
  const found = (rel) => present(rel).catch(() => true);

  function flush() {
    const dirs = [...waiting];
    waiting.clear();
    mark(dirs);
  }

  function keep(entry) {
    if (now() - entry.markedAt < MARK_MS) return;
    entry.markedAt = now();
    if (waiting.size === 0) Promise.resolve().then(flush);
    waiting.add(absolute(entry.dir));
  }

  async function verify(entry) {
    entry.checked = epoch;
    const there = await Promise.all(filesOf(entry, entry.dir).map(found));
    if (!there.includes(false)) return;
    shown.delete(entry);
    gone(entry);
  }

  function look(entry) {
    if (entry.checked !== epoch) verify(entry);
  }

  return {
    ready(entry) {
      entry.dir = entry.probe.slice(0, entry.probe.lastIndexOf("/"));
      entry.checked = epoch;
      keep(entry);
    },
    use(entry) {
      shown.add(entry);
      keep(entry);
      look(entry);
    },
    hold() {
      shown.forEach(keep);
    },
    recheck() {
      epoch += 1;
      shown.forEach(look);
    },
    expire() {
      epoch += 1;
    },
    check(key, source) {
      if (key === seen) return;
      seen = key;
      epoch += 1;
      shown.clear();
      if (!source) return;
      found(source).then((there) => {
        if (!there) lost("source");
      });
    },
  };
}
