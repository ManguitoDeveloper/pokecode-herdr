import { join } from "node:path";
import { AGENTS } from "./config.mjs";

const SESSION_ID_MAX = 100;

export const safe = (value) => String(value ?? "").replace(/[^a-zA-Z0-9_-]/g, "");

export const isSessionId = (value) =>
  typeof value === "string" &&
  value !== "" &&
  value.length <= SESSION_ID_MAX &&
  safe(value) === value;

export const agentFile = (session, id, kind) =>
  join(AGENTS, `${safe(session)}__${safe(id)}.${kind}.json`);

export const sessionLock = (dir, session) => join(dir, `.${safe(session)}.lock`);

export const endedFile = (session) => join(AGENTS, `.${safe(session)}.ended`);

export const leadId = () => process.env.AGENT_SANDBOX_LEAD ?? process.env.HC_TERMINAL_ID ?? null;
