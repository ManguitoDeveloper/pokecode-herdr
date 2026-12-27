import { readRecords } from "../../core/files.mjs";

export { readRecords };

const HANDBACK_TOOL = "SubagentHandback";

const blocksOf = (record) =>
  Array.isArray(record?.message?.content) ? record.message.content : [];

const assistantRecords = (records) =>
  records.filter(
    (record) =>
      record?.message?.role === "assistant" && (record.type ?? "assistant") === "assistant"
  );

const handbackOf = (blocks) => {
  const handback = blocks.find(
    (block) => block?.type === "tool_use" && block.name === HANDBACK_TOOL
  );
  return typeof handback?.input?.message === "string" ? handback.input.message : "";
};

const textOf = (blocks) =>
  blocks
    .filter((block) => block?.type === "text" && block.text)
    .map((block) => block.text)
    .join("\n");

export const lastReply = (records) => {
  for (const record of assistantRecords(records).reverse()) {
    const blocks = blocksOf(record);
    const text = handbackOf(blocks) || textOf(blocks);
    if (text) return text;
  }
  return "";
};

export const reportOf = (records) => {
  const blocks = blocksOf(assistantRecords(records).at(-1));
  const handback = handbackOf(blocks);
  if (handback) return handback;
  return blocks.some((block) => block?.type === "tool_use") ? "" : textOf(blocks);
};

export const narrationOf = (records) => {
  const record = assistantRecords(records)
    .reverse()
    .find((item) => textOf(blocksOf(item)));
  if (!record) return null;
  return { text: textOf(blocksOf(record)), at: Date.parse(record.timestamp) };
};

export const actualModel = (records) => {
  let model = "";
  let effort = "";
  for (const record of records) {
    if (record?.type === "api-request") {
      model = record.params?.model || model;
      effort = record.params?.output_config?.effort || effort;
      continue;
    }
    if (record?.message?.role === "assistant") model = record.message.model || model;
  }
  return { model, effort };
};
