import { RESTART_WARNING } from "../utils/reasons.js";

const NODE_NEEDED = 24;
const NODE_VERSION = /^v(\d+)\.\d+\.\d+[ \t]*$/gm;
const ENGINE_COMMAND = /^(?:\/.*\/)?node(?: -\S+)* (?:.*\/)?bin\/pokecoded\.mjs(?: |$)/;
const PS_ROW = /^\s*(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)\s+(.*)$/;
const START_SLACK_MS = 5000;
const MAY_BE_WORKING = new Set(["starting", "working", "blocked"]);
const ENGINE_FILES = [
  "bin/pokecoded.mjs",
  "node_modules/@anthropic-ai/claude-agent-sdk/package.json",
];
const STOP_CHECKS = 25;
const STOP_POLL_MS = 200;

async function nodeState(host, daemonDir, timeout) {
  for (const file of ENGINE_FILES)
    if ((await host.readText(`${daemonDir}/${file}`)) === null) return true;
  try {
    const result = await host.run("/bin/zsh", ["-lic", "node --version"], timeout);
    const version = [...String(result.stdout ?? "").matchAll(NODE_VERSION)].at(-1);
    return result.code !== 0 || version === undefined || Number(version[1]) < NODE_NEEDED;
  } catch {
    return null;
  }
}

export function runsEngine(row, info, now) {
  const [, days, hours, minutes, seconds, command] = PS_ROW.exec(row.trim()) ?? [];
  if (command === undefined || !ENGINE_COMMAND.test(command)) return false;
  if (typeof info.started !== "number") return true;
  const hoursUp = Number(days ?? 0) * 24 + Number(hours ?? 0);
  const up = ((hoursUp * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000;
  return now - up <= info.started + START_SLACK_MS;
}

async function gone(host, info, alive) {
  for (let check = 0; check < STOP_CHECKS; check += 1) {
    if (!(await alive(info))) return true;
    await host.sleep(STOP_POLL_MS);
  }
  return false;
}

async function stopEngine({ host, request, readDaemon, alive, timeout }) {
  const info = await readDaemon();
  const asked = await request("shutdown", {}).then(
    () => true,
    () => false
  );
  if (info === null || !(await alive(info))) return;
  if (asked && (await gone(host, info, alive))) return;
  for (const signal of ["-TERM", "-KILL"]) {
    if (!(await alive(info))) return;
    await host.run("/bin/kill", [signal, String(info.pid)], timeout);
    if (await gone(host, info, alive)) return;
  }
}

export function createRepair({ host, request, readDaemon, restart, outage, summaries, timeout }) {
  let missing = null;
  let restarting = null;

  async function alive(info) {
    try {
      const args = ["-ww", "-o", "etime=,command=", "-p", String(info.pid)];
      const result = await host.run("/bin/ps", args, timeout);
      return result.code === 0 && runsEngine(String(result.stdout ?? ""), info, host.now());
    } catch {
      return false;
    }
  }

  async function restartOnce() {
    await stopEngine({ host, request, readDaemon, alive, timeout });
    restart();
  }

  return {
    alive,
    async missing(daemonDir, launchMs) {
      missing ??= await nodeState(host, daemonDir, launchMs);
      return missing === true;
    },
    forget() {
      missing = null;
    },
    restartEngine() {
      restarting ??= restartOnce().finally(() => {
        restarting = null;
      });
      return restarting;
    },
    restarting: () => restarting !== null,
    restartWarning() {
      const busy =
        outage()?.alive === true || summaries().some((chat) => MAY_BE_WORKING.has(chat.state));
      return busy ? RESTART_WARNING : null;
    },
  };
}
