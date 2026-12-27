export const PROBE_FLAG = ".keyprobe.on";
export const PROBE_LOG = ".keyprobe.log";
const MAX_LINES = 400;
const FLUSH_MS = 400;
const CHECK_MS = 2000;

/** @param {string} path */
export function isHiddenPath(path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.length > 1 && name.startsWith(".");
}

export function createKeyProbe({ dir, read, write, now, after }) {
  const flagPath = `${dir}/${PROBE_FLAG}`;
  const logPath = `${dir}/${PROBE_LOG}`;
  let on = false;
  let checkedAt = -Infinity;
  let scheduled = false;
  let lines = [];

  function check() {
    if (now() - checkedAt < CHECK_MS) return;
    checkedAt = now();
    Promise.resolve(read(flagPath)).then(
      (text) => {
        on = typeof text === "string";
      },
      () => {
        on = false;
      }
    );
  }

  function flush() {
    scheduled = false;
    if (!isHiddenPath(logPath)) return;
    Promise.resolve(write(logPath, `${lines.join("\n")}\n`)).catch(() => {});
  }

  function note(name, outcome, state) {
    check();
    if (!on) return;
    lines = [...lines, `${now()} ${name} ${outcome} ${JSON.stringify(state ?? null)}`].slice(
      -MAX_LINES
    );
    if (scheduled) return;
    scheduled = true;
    after(FLUSH_MS, flush);
  }

  return { note, check };
}
