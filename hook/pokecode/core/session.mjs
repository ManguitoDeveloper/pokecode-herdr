import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { onSessionCue } from "./cues.mjs";
import { AGENTS, FILE_MODE, PENDING } from "./config.mjs";
import { files, readJson, remove, writeJson } from "./files.mjs";
import { launchPending, runningHelpers } from "./helpers.mjs";
import { agentFile, endedFile, safe, sessionLock } from "./ids.mjs";
import { withLock } from "./lock.mjs";
import { writeSay } from "./say.mjs";
import { nextLineOf, setNext } from "./tasks.mjs";
import { spoken } from "./text.mjs";

const replyFrom = (event, adapter) => {
  if (typeof event.lastMessage === "string" && event.lastMessage.trim()) return event.lastMessage;
  return event.transcriptPath ? adapter.lastReply(adapter.readRecords(event.transcriptPath)) : "";
};

export const onTurnEnd = (event, adapter) => {
  if (event.agentId) return;
  const text = spoken(replyFrom(event, adapter));
  if (text) writeSay(event, { kind: "reply", type: null, text });
};

const deferredFile = (session) => agentFile(session, "lead", "stop");

const complete = (session) => {
  const held = readJson(deferredFile(session));
  if (!held || runningHelpers(session).length > 0 || launchPending(session)) return;
  remove(deferredFile(session));
  if (held.reply) writeSay(held.event, { kind: "reply", type: null, text: held.reply });
  setNext(held.event, held.next);
};

export const deferStop = (event, adapter) => {
  if (event.agentId) return;
  const { sessionId, harness, cwd, terminal, transcriptPath } = event;
  const held = {
    reply: spoken(replyFrom(event, adapter)),
    next: nextLineOf(event.lastMessage),
    event: { sessionId, harness, cwd, terminal, transcriptPath },
  };
  withLock(sessionLock(AGENTS, sessionId), () => {
    writeJson(deferredFile(sessionId), held);
    complete(sessionId);
  });
};

export const dropDeferred = (event) => {
  if (!event.agentId) remove(deferredFile(event.sessionId));
};

export const completeDeferred = (event) => {
  if (!existsSync(deferredFile(event.sessionId))) return;
  withLock(sessionLock(AGENTS, event.sessionId), () => complete(event.sessionId));
};

const endCue = onSessionCue("SessionEnd");

export const onSessionEnd = (event) => {
  const prefix = `${safe(event.sessionId)}__`;
  withLock(sessionLock(AGENTS, event.sessionId), () => {
    const own = [AGENTS, PENDING].flatMap((dir) =>
      files(dir)
        .filter((name) => name.startsWith(prefix))
        .map((name) => join(dir, name))
    );
    if (own.length > 0) writeFileSync(endedFile(event.sessionId), "", { mode: FILE_MODE });
    own.forEach(remove);
  });
  endCue(event);
};
