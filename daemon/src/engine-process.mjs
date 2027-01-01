import { execFile } from "node:child_process";

const ENGINE_COMMAND = /^(?:\/.*\/)?node(?: -\S+)* (?:.*\/)?bin\/pokecoded\.mjs(?: |$)/;
const ROW = /^([\d:-]+)\s+(.*)$/;
const START_SLACK_MS = 5000;
const PS_MS = 5000;

export function elapsedMs(elapsed) {
  const [seconds, minutes = 0, hours = 0, days = 0] = elapsed.split(/[-:]/).map(Number).reverse();
  return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

export function isEngineRow(row, started, now) {
  const [, elapsed, command] = ROW.exec(row.trim()) ?? [];
  if (command === undefined || !ENGINE_COMMAND.test(command)) return false;
  return typeof started !== "number" || now - elapsedMs(elapsed) <= started + START_SLACK_MS;
}

export function runsAsEngine({ pid, started }) {
  const args = ["-ww", "-o", "etime=,command=", "-p", String(pid)];
  return new Promise((resolve) => {
    execFile("/bin/ps", args, { timeout: PS_MS }, (error, stdout) =>
      resolve(!error && isEngineRow(stdout, started, Date.now()))
    );
  });
}
