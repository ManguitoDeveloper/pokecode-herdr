import { MKDIR, createTextFile } from "./file.js";

export const OSASCRIPT = "/usr/bin/osascript";
export const PKILL = "/usr/bin/pkill";
export const PLAYER_SCRIPT = "tools/radio/player.jxa";
const MARKER_PREFIX = "pokecode-radio:";
export const BEAT_MS = 3000;
const EXEC_TIMEOUT_MS = 600000;
const FAST_EXIT_MS = 1000;
const DEFAULT_STALE_MS = 12000;
const STATUS_STALE_MS = 6000;
/** @public */
export const ENDS = Object.freeze(["ended", "stopped", "stale", "handoff", "failed"]);

export const markerOf = (dir) => `${MARKER_PREFIX}${dir}`;

export function playerArgv({
  script,
  marker,
  id,
  file,
  ctlPath,
  statusPath,
  startAt,
  paused,
  volume,
  staleMs,
  handoffMs,
}) {
  const argv = [
    "-l",
    "JavaScript",
    script,
    marker,
    id,
    file,
    ctlPath,
    statusPath,
    String(startAt),
    paused ? "1" : "0",
    String(volume),
  ];
  if (staleMs === undefined && handoffMs === undefined) return argv;
  argv.push(String(staleMs ?? DEFAULT_STALE_MS));
  if (handoffMs !== undefined) argv.push(String(handoffMs));
  return argv;
}

const REGEX_META = /[.*+?^${}()|[\]\\]/g;

export const sweepArgv = (marker) => ["-TERM", "-f", `${marker.replace(REGEX_META, "\\$&")} `];

export function parseExit(stdout) {
  const lines = String(stdout ?? "")
    .split("\n")
    .filter((line) => line.trim() !== "");
  const last = lines[lines.length - 1];
  if (last === undefined) return null;
  try {
    const parsed = JSON.parse(last);
    if (!ENDS.includes(parsed?.end)) return null;
    const position = Number.isFinite(parsed.position) && parsed.position > 0 ? parsed.position : 0;
    return { end: parsed.end, position, paused: parsed.paused === true };
  } catch {
    return null;
  }
}

export function parseStatus(text, id) {
  try {
    const parsed = JSON.parse(String(text ?? ""));
    if (parsed?.id !== id) return null;
    return {
      position: Number(parsed.position) || 0,
      duration: Number(parsed.duration) || 0,
      playing: parsed.playing === true,
      volume: Number(parsed.volume) || 0,
    };
  } catch {
    return null;
  }
}

export function parseReported(text) {
  try {
    const parsed = JSON.parse(String(text ?? ""));
    const position = Number(parsed?.position);
    const at = Number(parsed?.at);
    if (!Number.isFinite(position) || !Number.isFinite(at)) return null;
    return { position, at };
  } catch {
    return null;
  }
}

export function createRadioPlayer({
  exec,
  readTextFile,
  writeTextFile,
  now,
  after,
  dir,
  script,
  staleMs,
  handoffMs,
}) {
  const marker = markerOf(dir);
  const ctlPath = `${dir}/ctl.json`;
  const statusPath = `${dir}/status.json`;
  const ctlFile = createTextFile({ path: ctlPath, readTextFile, writeTextFile });
  let counter = 0;
  let session = null;
  let cancelBeat = null;

  const sweep = () => exec(PKILL, sweepArgv(marker), { timeout: 5000 }).catch(() => null);

  const flush = (target) => {
    target.writes = target.writes.then(() =>
      ctlFile.write(`${JSON.stringify({ v: 1, id: target.id, ...target.ctl })}\n`)
    );
    return target.writes;
  };

  const stopBeat = () => {
    if (cancelBeat === null) return;
    cancelBeat();
    cancelBeat = null;
  };

  const beat = (target) => {
    stopBeat();
    cancelBeat = after(BEAT_MS, () => {
      if (session !== target || target.over) return;
      target.ctl = { ...target.ctl, beat: now() };
      flush(target);
      beat(target);
    });
  };

  const launch = async (target, startAt, paused) => {
    const startedAt = now();
    let result = null;
    try {
      result = await exec(
        OSASCRIPT,
        playerArgv({
          script,
          marker,
          id: target.id,
          file: target.file,
          ctlPath,
          statusPath,
          startAt,
          paused,
          volume: target.ctl.volume,
          staleMs,
          handoffMs,
        }),
        { timeout: EXEC_TIMEOUT_MS }
      );
    } catch {
      return { end: "failed", reason: "missing", position: startAt, paused };
    }
    const line = parseExit(result.stdout);
    const elapsed = now() - startedAt;
    if (line === null) return { end: "stopped", reason: null, position: startAt, paused };
    if (line.end === "ended" && elapsed < FAST_EXIT_MS && startAt === 0)
      return { ...line, end: "failed", reason: "fast" };
    return { ...line, reason: null };
  };

  const run = async (target, startAt, paused) => {
    await sweep();
    await exec(MKDIR, ["-p", "-m", "700", dir], { timeout: 5000 }).catch(() => null);
    if (target.over) return { end: "stopped", reason: null, position: startAt, paused };
    target.ctl = { ...target.ctl, beat: now() };
    await flush(target);
    let from = startAt;
    let held = paused;
    for (;;) {
      if (target.over) return { end: "stopped", reason: null, position: from, paused: held };
      const outcome = await launch(target, from, held);
      if (outcome.end !== "handoff" || target.over || target.ctl.stop)
        return finish(target, outcome);
      from = outcome.position;
      held = outcome.paused;
    }
  };

  const finish = (target, outcome) => {
    target.over = true;
    if (session === target) {
      stopBeat();
      session = null;
    }
    return outcome;
  };

  const start = ({ file, startAt = 0, paused = false, volume }) => {
    if (session !== null) session.over = true;
    counter += 1;
    const target = {
      id: `${now()}-${counter}`,
      file,
      over: false,
      writes: Promise.resolve(),
      ctl: { volume, fadeMs: 0, paused, stop: false, beat: now() },
    };
    session = target;
    beat(target);
    return run(target, startAt, paused);
  };

  const update = (change) => {
    if (session === null) return Promise.resolve();
    session.ctl = { ...session.ctl, ...change, beat: now() };
    return flush(session);
  };

  const status = async () => {
    if (session === null) return null;
    let text = null;
    try {
      text = await readTextFile(statusPath);
    } catch {
      return null;
    }
    return advanced(parseStatus(text, session.id), parseReported(text));
  };

  const advanced = (read, seen) => {
    if (read?.playing !== true || seen === null) return read;
    const elapsed = Math.min(Math.max(now() - seen.at, 0), STATUS_STALE_MS) / 1000;
    const end = read.duration > 0 ? read.duration : Infinity;
    return { ...read, position: Math.min(end, read.position + elapsed) };
  };

  const reported = async () => {
    try {
      return parseReported(await readTextFile(statusPath));
    } catch {
      return null;
    }
  };

  const close = async () => {
    stopBeat();
    if (session === null) return;
    const target = session;
    target.ctl = { ...target.ctl, stop: true, beat: now() };
    const written = await flush(target);
    target.over = true;
    session = null;
    if (!written) await sweep();
  };

  return {
    start,
    setVolume: (volume, fadeMs = 0) => update({ volume, fadeMs }),
    setPaused: (paused) => update({ paused }),
    status,
    reported,
    close,
  };
}
