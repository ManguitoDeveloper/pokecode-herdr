const BACKGROUND_UNKNOWN_MS = 60 * 60 * 1000;

const launches = (msg) =>
  msg.type === "assistant" &&
  (msg.message?.content ?? []).some(
    (block) => block.type === "tool_use" && block.input?.run_in_background === true
  );

export function createBackground({ now, unknownMs = BACKGROUND_UNKNOWN_MS }) {
  let reported = null;
  let unreportedUntil = 0;
  const count = () => reported ?? Number(now() < unreportedUntil);
  return {
    count,
    hear(msg) {
      if (launches(msg)) unreportedUntil = now() + unknownMs;
      if (msg.type === "system" && msg.subtype === "background_tasks_changed")
        reported = msg.tasks.filter((task) => !task.ambient).length;
    },
    busy: () => count() > 0,
  };
}

export function backgroundOf(live) {
  const running = live?.background.count() ?? 0;
  return running > 0 ? { background: running } : {};
}
