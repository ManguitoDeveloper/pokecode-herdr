import { createClock } from "./clock.js";

export function guarded(work) {
  try {
    work();
    return null;
  } catch (error) {
    return { error };
  }
}

/** @param {{ error: unknown } | null} failed */
function rethrow(failed) {
  if (failed !== null) throw failed.error;
}

/**
 * @param {(ms: number, run: (cx: any) => void) => any} after
 * @param {{ clock?: ReturnType<typeof createClock>,
 *   ran?: (failed: { error: unknown } | null) => void,
 *   replaced?: (late: number) => void }} [watch]
 */
export function createOneShot(after, { clock = createClock(), ran = rethrow, replaced } = {}) {
  let held = null;

  const late = () => (held === null ? 0 : clock.overdue(held.due));
  const pending = () => held !== null && late() === 0;

  const cancel = () => {
    held?.task?.cancel?.();
    held = null;
  };

  /** @param {(cx: any) => void} work */
  const queue = (work, wait = 0) => {
    if (pending()) return;
    const lost = late();
    cancel();
    if (lost > 0) replaced?.(lost);
    const entry = { due: clock.now() + wait, task: null };
    entry.task = after(wait, (cx) => {
      if (held !== entry) return;
      held = null;
      ran(guarded(() => work(cx)));
    });
    held = entry;
  };

  return { queue, cancel, late, pending };
}

/**
 * @param {Parameters<typeof createOneShot>[0]} after
 * @param {Parameters<typeof createOneShot>[1]} watch
 * @param {(cx: any, key: string) => void} send
 */
export function createBatch(after, watch, send) {
  const keys = new Set();
  const shot = createOneShot(after, watch);

  function flush(cx) {
    let first = null;
    for (const key of [...keys]) {
      keys.delete(key);
      const failed = guarded(() => send(cx, key));
      if (failed === null) continue;
      keys.add(key);
      first ??= failed;
    }
    rethrow(first);
  }

  const retry = () => {
    if (keys.size > 0) shot.queue(flush);
  };

  return {
    add(key) {
      keys.add(key);
      retry();
    },
    retry,
    delete: (key) => keys.delete(key),
    reset() {
      keys.clear();
      shot.cancel();
    },
  };
}
