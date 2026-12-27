import { readRecords } from "../../core/files.mjs";
import { capped } from "./caps.mjs";

export { readRecords };

const HANDBACK_TOOL = "send_message";
const TURN_OPENING = "USER_INPUT";
const ANSWERING = new Set(["PLANNER_RESPONSE", "SYSTEM_MESSAGE"]);

const responses = (records) => records.filter((record) => record?.type === "PLANNER_RESPONSE");

const callsOf = (record) => (Array.isArray(record?.tool_calls) ? record.tool_calls : []);

const saidOf = (record) => (typeof record?.content === "string" ? record.content : "");

const lastSaidRecord = (records) => responses(records).findLast(saidOf);

export const lastReply = (records) => {
  const opened = records.findLastIndex((record) => record?.type === TURN_OPENING);
  return capped(saidOf(lastSaidRecord(records.slice(opened + 1))));
};

export const typedUnanswered = (records) => {
  const typed = records.findLastIndex((record) => record?.type === TURN_OPENING);
  return typed >= 0 && !records.slice(typed + 1).some((record) => ANSWERING.has(record?.type));
};

export const lastTypedStep = (records) =>
  records.findLast((record) => record?.type === TURN_OPENING)?.step_index;

export const reportOf = (records) => {
  const sent = responses(records)
    .flatMap(callsOf)
    .findLast((call) => call?.name === HANDBACK_TOOL && typeof call.args?.Message === "string");
  if (sent) return capped(sent.args.Message);
  const last = responses(records).at(-1);
  return callsOf(last).length > 0 ? "" : capped(saidOf(last));
};

export const narrationOf = (records) => {
  const record = lastSaidRecord(records);
  return record ? { text: capped(saidOf(record)), at: Date.parse(record.created_at) } : null;
};

export const actualModel = (records) => ({
  model: records.findLast((record) => record?.model)?.model ?? "",
  effort: "",
});
