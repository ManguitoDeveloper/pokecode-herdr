import { basename } from "node:path";
import { AGENTS, SAY_MAX_CHARS } from "./config.mjs";
import { readJson, remove, writeJson } from "./files.mjs";
import { isOver } from "./helpers.mjs";
import { agentFile, sessionLock } from "./ids.mjs";
import { withLock } from "./lock.mjs";
import { PROGRESS_LINES } from "./phrases/lines.mjs";
import { firstUsable, narrated } from "./phrases/words.mjs";
import { writeAgentSay } from "./say.mjs";
import { redact } from "./redact.mjs";
import { short } from "./text.mjs";

const PROGRESS_TAIL_BYTES = 128 * 1024;
const PROGRESS_EVERY_MS = 15 * 1000;
const BEAT_EVERY_MS = 60 * 1000;
const TOUCH_GAP_MS = 1500;
const TOUCH_REFRESH_MS = 20 * 1000;
const TOUCH_NAME_MAX = 80;
const WORKING = "Working on it";
const TOUCH_OPS = { read: "read", edit: "edit", write: "write" };

const narration = (adapter, transcript, since) => {
  if (!transcript) return "";
  const said = adapter.narrationOf(adapter.readRecords(transcript, PROGRESS_TAIL_BYTES));
  if (!said || !(said.at > since)) return "";
  return narrated(said.text);
};

const touchOf = (event, now) => {
  const op = Object.hasOwn(TOUCH_OPS, event.tool) ? TOUCH_OPS[event.tool] : null;
  const { path } = event.input;
  if (!op || typeof path !== "string" || !basename(path)) return null;
  return { op, file: redact(basename(path)).slice(0, TOUCH_NAME_MAX), at: now };
};

const worthRecording = (known, touch) => {
  if (touch === null) return false;
  if (!known) return true;
  if (touch.at - known.at < TOUCH_GAP_MS) return false;
  return (
    known.file !== touch.file || known.op !== touch.op || touch.at - known.at >= TOUCH_REFRESH_MS
  );
};

const onBeat = (event, adapter, now) => {
  const path = agentFile(event.sessionId, event.agentId, "start");
  const start = readJson(path);
  if (!start) return null;
  const touch = touchOf(event, now);
  const transcript = start.transcript || adapter.transcriptOf(event);
  const recorded = Boolean(start.transcript) || !transcript;
  const beating = now - (start.beat ?? 0) >= BEAT_EVERY_MS || !recorded;
  const touching = worthRecording(start.touch, touch);
  if (!beating && !touching) return { ...start, transcript };
  withLock(sessionLock(AGENTS, event.sessionId), () => {
    const fresh = readJson(path);
    if (!fresh) return;
    writeJson(path, {
      ...fresh,
      ...(transcript ? { transcript } : {}),
      ...(beating ? { beat: now } : {}),
      ...(touching ? { touch } : {}),
    });
  });
  return { ...start, transcript };
};

export const onProgress = (event, adapter) => {
  const start = onBeat(event, adapter, Date.now());
  if (!start || isOver(event.sessionId, event.agentId, start)) return;
  const build = Object.hasOwn(PROGRESS_LINES, event.tool) ? PROGRESS_LINES[event.tool] : null;
  const line = build ? build(event.input) : "";
  if (line === null) return;
  const path = agentFile(event.sessionId, event.agentId, "say");
  const known = readJson(path);
  if (Date.now() - (known?.at ?? 0) < PROGRESS_EVERY_MS) return;
  const text = short(
    firstUsable(narration(adapter, start.transcript, known?.at ?? 0), line) || WORKING,
    SAY_MAX_CHARS
  );
  if (text === known?.text) return;
  writeAgentSay(event, { kind: "progress", text });
  if (isOver(event.sessionId, event.agentId, start)) remove(path);
};
