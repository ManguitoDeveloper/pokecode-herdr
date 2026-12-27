import { homedir } from "node:os";
import { join } from "node:path";

export const ROOT = join(homedir(), ".local", "state", "pokecode");
export const AGENTS = join(ROOT, "agents");
export const PENDING = join(ROOT, "pending");
export const PROGRESS = join(ROOT, "progress");
export const CUES = join(ROOT, "cues");
export const TERMINALS = join(ROOT, "terminals");
export const ADAPTERS = join(ROOT, "adapters");
export const AGENT_MAX_AGE_MS = 12 * 60 * 60 * 1000;
export const PENDING_MAX_AGE_MS = 60 * 1000;
export const DEFAULT_TYPE = "general-purpose";
export const INHERIT = "inherit";
export const SAY_MAX_CHARS = 240;
export const FILE_MODE = 0o600;
export const DIR_MODE = 0o700;
