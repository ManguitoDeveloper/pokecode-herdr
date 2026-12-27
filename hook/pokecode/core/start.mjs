import { existsSync } from "node:fs";
import { writeCue } from "./cues.mjs";
import { AGENTS } from "./config.mjs";
import { readJson, remove, writeJson } from "./files.mjs";
import { identity } from "./helpers.mjs";
import { agentFile, endedFile, sessionLock } from "./ids.mjs";
import { withLock } from "./lock.mjs";
import { claimDescription } from "./pending.mjs";
import { configured, retyped } from "./roles.mjs";
import { startLine, writeAgentSay } from "./say.mjs";
import { spoken } from "./text.mjs";

export const onStart = (event, adapter) => {
  if (!event.agentId || !event.agentType) return;
  const { sessionId: session, agentId: id } = event;
  const record = identity(event);
  const transcript = adapter.transcriptOf(event);
  const settings = configured(record.type, event.cwd, adapter);
  const namedFile = agentFile(session, id, "named");
  const early = readJson(namedFile)?.type;
  const earlySettings = early ? configured(early, event.cwd, adapter) : null;
  const written = withLock(sessionLock(AGENTS, session), () => {
    if (event.derived && existsSync(agentFile(session, id, "start"))) return false;
    remove(endedFile(session));
    const named = readJson(namedFile);
    const late = named?.type && named.type !== early;
    const namedSettings = late ? configured(named.type, event.cwd, adapter) : earlySettings;
    const found = named ? spoken(named.description) : claimDescription(session, record.type);
    remove(agentFile(session, id, "stop"));
    writeJson(agentFile(session, id, "start"), {
      ...record,
      ...settings,
      ...retyped(record, named?.type, namedSettings),
      ...(transcript ? { transcript } : {}),
      description: found,
      started: Date.now(),
    });
    writeAgentSay(event, { kind: "start", text: startLine(found) });
    return true;
  });
  if (written) writeCue(event, "agentStart");
};
