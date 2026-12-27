import { homedir } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import { readBackward } from "../history.mjs";
import { LIMITS } from "../protocol.mjs";
import { createAntigravityCatalog } from "./antigravity-catalog.mjs";
import { helperTranscripts, withHelperEnds } from "./antigravity-helpers.mjs";
import { createAntigravityNormalizer, UNREAD_LINE } from "./antigravity-normalize.mjs";
import { createPathCheck, withPathChecks } from "./antigravity-paths.mjs";
import { createAntigravityQuota } from "./antigravity-quota.mjs";

/** @import { TranscriptReader } from "./index.mjs" */

const FULL = "transcript_full.jsonl";
const SHORT = "transcript.jsonl";
const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const TRANSCRIPT = new RegExp(`^${ID}/\\.system_generated/logs/transcript(?:_full)?\\.jsonl$`);
const ITEM_STEP = /^step:(\d+)(?::|$)/;

export function antigravityRoot() {
  return join(homedir(), ".gemini", "antigravity-cli", "brain");
}

function unusable(buffer) {
  if (buffer?.length === 0) return null;
  return { type: UNREAD_LINE, oversize: buffer === null || buffer.length > LIMITS.LINE_BYTES };
}

function parse(buffer, terminated = false) {
  const lost = () => (terminated ? unusable(buffer) : null);
  if (buffer === null || buffer.length > LIMITS.LINE_BYTES) return lost();
  try {
    return JSON.parse(buffer.toString("utf8")) ?? lost();
  } catch {
    return lost();
  }
}

function isTurnStart(line) {
  if (line?.type === "USER_INPUT") return true;
  return line?.type === "SYSTEM_MESSAGE" && line.step_index === 0;
}

const FORMAT = {
  parse,
  anchor: (before) => {
    const step = Number(ITEM_STEP.exec(before)?.[1] ?? -1);
    return (buffer) => parse(buffer)?.step_index === step;
  },
  startsTurn: (buffer) => isTurnStart(parse(buffer)),
  isTurnStart,
};

function stopState(line, previous) {
  if (line?.type === "PLANNER_RESPONSE") return line.status === "DONE" && !line.tool_calls?.length;
  if (line?.type === "USER_INPUT" || line?.type === "SYSTEM_MESSAGE") return false;
  return previous;
}

const accepts = (real, inside) => TRANSCRIPT.test(inside.split(sep).join("/"));

function historyOf(createNormalizer) {
  return async function loadHistory(path, { turns, before = null }) {
    const page = await readBackward(path, { turns, before, format: FORMAT });
    const normalizer = createNormalizer({ path });
    for (const line of page.lines) normalizer.push(line);
    if (before !== null) normalizer.close();
    await normalizer.settle();
    return { items: normalizer.items(), more: page.more };
  };
}

/**
 * @param {{ brain?: string, agyPath?: string | null, env?: Record<string, string | undefined>, now?: () => number, files?: Parameters<typeof createPathCheck>[0]["files"] }} [options]
 * @returns {TranscriptReader}
 */
export function createAntigravityReader(options = {}) {
  const { brain = antigravityRoot(), agyPath = null, env, now, files } = options;
  const check = createPathCheck({ files });
  const catalog = createAntigravityCatalog({ binary: agyPath, env, now });
  const locate = helperTranscripts({ brain, accepts });
  const createNormalizer = (
    /** @type {{ path?: string, [option: string]: any }} */ { path, ...options }
  ) =>
    withHelperEnds(
      createAntigravityNormalizer({ ...options, encoded: basename(path ?? "") === SHORT }),
      { locate, stopState }
    );
  /** @type {TranscriptReader} */
  const reader = {
    id: "antigravity",
    roots: () => [brain],
    accepts,
    rejections: {
      outside: "path is outside the Antigravity conversation folder",
      name: "path is not an Antigravity transcript",
    },
    prefer: (path) => (basename(path) === SHORT ? join(dirname(path), FULL) : path),
    loadHistory: historyOf(createNormalizer),
    createNormalizer: (options) => withPathChecks(createNormalizer(options), options, check),
    stopState,
    unusable,
    listSessions: ({ cwd }) => catalog.chats(cwd),
    listModels: () => catalog.models(),
    stop: catalog.stop,
  };
  if (!agyPath) return reader;
  return {
    ...reader,
    catalog: true,
    createQuotaSource: (options) => createAntigravityQuota({ ...options, binary: agyPath }),
  };
}
