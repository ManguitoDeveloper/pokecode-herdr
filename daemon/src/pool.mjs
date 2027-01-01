import { LIMITS } from "./protocol.mjs";

const DEFAULT_IDLE_CLOSE_MS = 10 * 60 * 1000;
const MAX_SWEEP_MS = 60 * 1000;

export function createPool({
  cap = LIMITS.POOL,
  idleCloseMs = DEFAULT_IDLE_CLOSE_MS,
  now = Date.now,
  every = (run, ms) => {
    const timer = setInterval(run, ms);
    timer.unref();
    return () => clearInterval(timer);
  },
} = {}) {
  const entries = new Map();
  let stopSweep = null;

  const closeHandle = async (handle) => {
    try {
      await handle.close();
    } catch {
      return;
    }
  };

  function victim() {
    const idle = [...entries].filter(([, entry]) => !entry.handle.busy());
    if (idle.length === 0) return null;
    return idle.reduce((oldest, current) =>
      current[1].lastUsed < oldest[1].lastUsed ? current : oldest
    )[0];
  }

  function drop(chat) {
    const entry = entries.get(chat);
    entries.delete(chat);
    return entry;
  }

  function admit(chat, handle) {
    const known = entries.get(chat);
    if (known) {
      known.handle = handle;
      known.lastUsed = now();
      return { ok: true, closing: Promise.resolve() };
    }
    let closing = Promise.resolve();
    if (entries.size >= cap) {
      const oldest = victim();
      if (oldest === null) {
        return {
          ok: false,
          code: "busy",
          message: `${cap} chats are working, waiting or running something in the background; stop one or wait for it to finish`,
        };
      }
      closing = closeHandle(drop(oldest).handle);
    }
    entries.set(chat, { handle, lastUsed: now() });
    return { ok: true, closing };
  }

  function touch(chat) {
    const entry = entries.get(chat);
    if (entry) entry.lastUsed = now();
  }

  function release(chat) {
    drop(chat);
  }

  async function sweep() {
    const cutoff = now() - idleCloseMs;
    const stale = [...entries].filter(
      ([, entry]) => entry.lastUsed <= cutoff && !entry.handle.busy()
    );
    const closed = stale.map(([chat]) => chat);
    await Promise.all(stale.map(([chat]) => closeHandle(drop(chat).handle)));
    return closed;
  }

  function start() {
    if (stopSweep) return;
    stopSweep = every(sweep, Math.min(MAX_SWEEP_MS, Math.max(1, Math.floor(idleCloseMs / 4))));
  }

  function stop() {
    if (!stopSweep) return;
    stopSweep();
    stopSweep = null;
  }

  async function drain() {
    stop();
    const all = [...entries.keys()];
    await Promise.all(all.map((chat) => closeHandle(drop(chat).handle)));
    return all;
  }

  return {
    admit,
    touch,
    release,
    sweep,
    start,
    stop,
    drain,
    has: (chat) => entries.has(chat),
    chats: () => [...entries.keys()],
    get size() {
      return entries.size;
    },
  };
}
