import { writeJson } from "./files.mjs";
import { agentFile } from "./ids.mjs";
import { expandHome, spoken } from "./text.mjs";

const LEAD_ID = "lead";

export const writeLine = (event, id, say) =>
  writeJson(agentFile(event.sessionId, id, "say"), {
    terminal: event.terminal,
    at: Date.now(),
    ...say,
    harness: event.harness,
  });

export const leadTranscript = (event) =>
  typeof event.transcriptPath === "string" && event.transcriptPath
    ? expandHome(event.transcriptPath)
    : null;

export const writeSay = (event, say) =>
  writeLine(event, LEAD_ID, {
    transcript: leadTranscript(event),
    cwd: event.cwd,
    ...say,
  });

export const writeAgentSay = (event, say) =>
  writeLine(event, event.agentId, { agent: event.agentId, ...say });

export const startLine = (description) => spoken(description ? `On it: ${description}` : "On it!");
