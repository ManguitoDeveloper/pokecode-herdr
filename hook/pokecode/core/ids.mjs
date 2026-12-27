import { join } from "node:path";
import { AGENTS } from "./config.mjs";

export const safe = (value) => String(value ?? "").replace(/[^a-zA-Z0-9_-]/g, "");

export const agentFile = (session, id, kind) =>
  join(AGENTS, `${safe(session)}__${safe(id)}.${kind}.json`);

export const sessionLock = (dir, session) => join(dir, `.${safe(session)}.lock`);

export const endedFile = (session) => join(AGENTS, `.${safe(session)}.ended`);

export const leadId = () => process.env.AGENT_SANDBOX_LEAD ?? process.env.HC_TERMINAL_ID ?? null;
