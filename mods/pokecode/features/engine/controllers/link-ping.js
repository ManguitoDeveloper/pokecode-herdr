export async function watchChannel({ sleep, ping, beat, quiet, ended, intervalMs, limit, onDead }) {
  let missed = 0;
  for (;;) {
    const turn = await Promise.race([sleep(intervalMs).then(() => true), ended.then(() => false)]);
    if (!turn) return;
    beat?.();
    if (!quiet()) {
      missed = 0;
      continue;
    }
    try {
      await ping();
      missed = 0;
    } catch (error) {
      if (error?.code === "link_down") return;
      if (error?.code !== "timeout") continue;
      missed += 1;
      if (missed >= limit) {
        onDead();
        return;
      }
    }
  }
}
