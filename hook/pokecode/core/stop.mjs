import { existsSync } from "node:fs";
import { helperCue } from "../../pokecode-cues.mjs";
import { writeCue } from "./cues.mjs";
import { AGENTS } from "./config.mjs";
import { readJson, remove, writeJson } from "./files.mjs";
import { identity, runningHelpers, sessionOver, waveSize } from "./helpers.mjs";
import { agentFile, sessionLock } from "./ids.mjs";
import { pause, withLock } from "./lock.mjs";
import { label, plain, spoken } from "./text.mjs";

const FLUSH_WAIT_MS = 150;

const awaitClosingReport = (path, adapter) => {
  const tries = Math.max(1, Math.ceil(adapter.waitBudgetMs / FLUSH_WAIT_MS));
  let records = [];
  for (let attempt = 0; attempt < tries; attempt++) {
    records = adapter.readRecords(path);
    const report = adapter.reportOf(records);
    if (report) return { records, report };
    if (records.length === 0) break;
    if (adapter.waitBudgetMs > 0) pause(FLUSH_WAIT_MS);
  }
  return { records, report: "" };
};

const closingOf = (event, adapter) => {
  try {
    return event.agentTranscriptPath
      ? awaitClosingReport(event.agentTranscriptPath, adapter)
      : { records: [], report: "" };
  } catch {
    return { records: [], report: "" };
  }
};

const finishFacts = (event, adapter, { records, report }) => {
  try {
    const actual = adapter.actualModel(records);
    const facts = { output: plain(report || event.lastMessage) };
    if (actual.model) facts.model = label(actual.model);
    if (actual.effort) facts.effort = label(actual.effort);
    return facts;
  } catch {
    return {};
  }
};

const describeBackground = (event) => {
  let own = "";
  for (const task of event.backgroundTasks) {
    if (!task?.id || !task.description) continue;
    const description = spoken(task.description);
    if (task.id === event.agentId) own = description;
    if (existsSync(agentFile(event.sessionId, task.id, "start"))) {
      writeJson(agentFile(event.sessionId, task.id, "desc"), {
        description,
        harness: event.harness,
      });
    }
  }
  return own;
};

const finishHelper = (event, adapter, own, closing) => {
  if (sessionOver(event.sessionId, event.agentId)) return;
  const ended = Date.now();
  const prior = readJson(agentFile(event.sessionId, event.agentId, "done"));
  const started = readJson(agentFile(event.sessionId, event.agentId, "start"))?.started ?? 0;
  const stopped = prior?.stopped === true && prior.ended >= started;
  writeJson(agentFile(event.sessionId, event.agentId, "done"), {
    ...identity(event),
    description: own,
    ...finishFacts(event, adapter, closing),
    ...(stopped ? { stopped } : {}),
    ended,
  });
  remove(agentFile(event.sessionId, event.agentId, "say"));
  if (stopped) return;
  writeCue(
    event,
    helperCue({
      report: closing.report || event.lastMessage,
      last: runningHelpers(event.sessionId).length === 0,
      wave: waveSize(event.sessionId),
    })
  );
};

export const onStop = (event, adapter) => {
  if (!event.agentId) return;
  const own = describeBackground(event);
  if (!event.agentType) return;
  const closing = closingOf(event, adapter);
  withLock(sessionLock(AGENTS, event.sessionId), () => finishHelper(event, adapter, own, closing));
};
