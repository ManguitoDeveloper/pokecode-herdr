import { createHash } from "node:crypto";
import { DEFAULT_TYPE } from "../../core/config.mjs";
import { readRecords } from "../../core/files.mjs";
import { isSessionId } from "../../core/ids.mjs";
import { cappedPrompt } from "./caps.mjs";
import { failed, inputOf, kindOf, launchedOf } from "./tools.mjs";
import { lastReply, lastTypedStep, typedUnanswered } from "./transcript.mjs";

const HARNESS = "antigravity";

const digest = (text) =>
  createHash("sha256")
    .update(String(text ?? ""))
    .digest("hex");

const eventOf = (payload, event, extra = {}) => ({
  harness: HARNESS,
  event,
  harnessEvent: payload.hookEventName,
  sessionId: payload.rootConversationId || payload.conversationId,
  agentId: null,
  agentType: null,
  cwd: payload.cwd ?? payload.workspacePaths?.[0] ?? null,
  transcriptPath: payload.transcriptPath,
  tool: kindOf(payload.toolCall?.name),
  toolName: payload.toolCall?.name,
  callId: payload.toolCall?.id,
  input: inputOf(payload),
  launched: null,
  backgroundTasks: [],
  interrupt: false,
  silentUnnamed: true,
  ...extra,
});

const toolEvents = (payload, extra) => {
  if (payload.hookEventName === "PreToolUse") return [eventOf(payload, "pre-tool", extra)];
  const event = failed(payload) ? "tool-failed" : "post-tool";
  return [eventOf(payload, event, { ...extra, launched: launchedOf(payload) })];
};

const noteLaunch = (payload, store) => {
  const launched = launchedOf(payload);
  if (!launched) return;
  store.update(payload.conversationId, (state) => {
    state.helpers ??= {};
    state.helpers[launched.id] = { ...state.helpers[launched.id], type: launched.type };
  });
};

const inputKey = (payload, records) => ({
  input: digest(payload.lastUserInput),
  step: lastTypedStep(records),
});

const sameInput = (kept, key) =>
  kept?.input === key.input &&
  (kept.step === undefined || key.step === undefined || kept.step === key.step);

const keptKey = (kept, key) =>
  sameInput(kept, key) ? { ...key, step: key.step ?? kept.step } : key;

const opensChat = (payload) => payload.initialNumSteps <= 1;

const newInvocation = (payload, store) => {
  const records = readRecords(payload.transcriptPath);
  const key = inputKey(payload, records);
  const woken = store.update(payload.conversationId, (state) => {
    const fresh = opensChat(payload) || typedUnanswered(records);
    const same = state.lead ? sameInput(state.lead, key) : !fresh;
    state.lead = keptKey(state.lead, key);
    return same;
  });
  const turn = eventOf(payload, "turn-start");
  if (woken) return [turn];
  const prompt = cappedPrompt(payload.lastUserInput);
  return [turn, eventOf(payload, "prompt", { prompt })];
};

const stopped = (payload, store) => {
  const idle = payload.fullyIdle !== false;
  const records = readRecords(payload.transcriptPath);
  store.update(payload.conversationId, (state) => {
    state.lead = keptKey(state.lead, inputKey(payload, records));
  });
  const lastMessage = lastReply(records);
  const stop = eventOf(payload, idle ? "stop" : "stop-deferred", { lastMessage });
  if (!payload.error) return [stop];
  return [eventOf(payload, "stop-failed"), stop];
};

const LEAD_EVENTS = {
  SessionStart: (payload) => [eventOf(payload, "session-start", { source: "startup" })],
  PreInvocation: (payload, store) =>
    payload.invocationNum === 0 ? newInvocation(payload, store) : [],
  PostInvocation: () => [],
  PreToolUse: (payload) => toolEvents(payload),
  PostToolUse: (payload, store) => {
    noteLaunch(payload, store);
    return toolEvents(payload);
  },
  Stop: stopped,
};

const isRestart = (payload) =>
  payload.hookEventName === "PreInvocation" &&
  payload.invocationNum === 0 &&
  payload.initialNumSteps > 0;

const isHelperStop = (payload) => payload.hookEventName === "Stop" && payload.fullyIdle !== false;

const helperState = (payload, store) =>
  store.update(payload.rootConversationId, (state) => {
    state.helpers ??= {};
    const known = (state.helpers[payload.conversationId] ??= {});
    const found = {
      type: known.type || DEFAULT_TYPE,
      first: !known.seen,
      restart: Boolean(known.stopped) && isRestart(payload),
    };
    known.seen = true;
    if (found.restart) known.stopped = false;
    if (isHelperStop(payload)) known.stopped = true;
    return found;
  });

const helperEvents = (payload, store) => {
  const { type, first, restart } = helperState(payload, store);
  const own = {
    agentId: payload.conversationId,
    agentType: type,
    transcriptPath: null,
    agentTranscriptPath: payload.transcriptPath,
  };
  const start = eventOf(payload, "agent-start", { ...own, derived: !restart });
  if (isHelperStop(payload)) {
    return [{ ...start, derived: true }, eventOf(payload, "agent-stop", own)];
  }
  const opening = first || restart ? [start] : [];
  if (!payload.toolCall) return opening;
  return [...opening, ...toolEvents(payload, own)];
};

export const normalize = (payload, env, store) => {
  const name = payload?.hookEventName;
  if (!Object.hasOwn(LEAD_EVENTS, name)) return null;
  const root = payload.rootConversationId || payload.conversationId;
  if (![root, payload.conversationId].every(isSessionId)) return null;
  if (root !== payload.conversationId) return helperEvents(payload, store);
  return LEAD_EVENTS[name](payload, store);
};
