import { existsSync } from "node:fs";
import { join } from "node:path";
import { AGENTS, DEFAULT_TYPE } from "./config.mjs";
import { files, olderThan, readJson } from "./files.mjs";
import { agentFile, endedFile, safe } from "./ids.mjs";

const RUNNING_STALE_MS = 10 * 60 * 1000;
const LAUNCH_START_MS = 60 * 1000;

export const hasEnded = (start, done) => Boolean(done) && done.ended >= start.started;

export const isOver = (session, id, start) =>
  hasEnded(start, readJson(agentFile(session, id, "done")));

export const identity = (event) => ({
  id: event.agentId,
  type: event.agentType || DEFAULT_TYPE,
  session: event.sessionId,
  terminal: event.terminal,
  cwd: event.cwd,
  harness: event.harness,
});

const helperRecords = (session) => {
  const prefix = `${safe(session)}__`;
  return files(AGENTS)
    .filter((name) => name.startsWith(prefix) && name.endsWith(".start.json"))
    .map((name) => ({
      start: readJson(join(AGENTS, name)),
      done: readJson(join(AGENTS, name.replace(/\.start\.json$/, ".done.json"))),
    }))
    .filter(({ start }) => start);
};

const isFinished = ({ start, done }) => hasEnded(start, done);

export const runningHelpers = (session) =>
  helperRecords(session).filter(
    (record) =>
      !isFinished(record) &&
      Date.now() - (record.start.beat ?? record.start.started) <= RUNNING_STALE_MS
  );

export const launchPending = (session) => {
  const prefix = `${safe(session)}__`;
  return files(AGENTS)
    .filter((name) => name.startsWith(prefix) && name.endsWith(".named.json"))
    .some(
      (name) =>
        !existsSync(join(AGENTS, name.replace(/\.named\.json$/, ".start.json"))) &&
        olderThan(join(AGENTS, name), LAUNCH_START_MS) === false
    );
};

export const waveSize = (session) => {
  const spans = helperRecords(session)
    .filter(isFinished)
    .map(({ start, done }) => [start.started, done.ended])
    .sort((one, other) => one[0] - other[0]);
  let size = 0;
  let reach = 0;
  for (const [from, to] of spans) {
    const fresh = from > reach;
    size = fresh ? 1 : size + 1;
    reach = fresh ? to : Math.max(reach, to);
  }
  return size;
};

export const sessionOver = (session, id) =>
  existsSync(endedFile(session)) && !existsSync(agentFile(session, id, "start"));
