import { parseUserText } from "./user-parts.js";

export const OWNER_ICON = 16;
const CODE_RATIO = 0.4;

const BLOCK_KINDS = new Set(["text", "paste", "command", "bash", "output", "task"]);
const CODE_LINE =
  /^\s{2,}\S|[{};]\s*$|=>|^\s*(?:\$|%|>|#!|\/\/|import |export |const |let |var |function |def |class |if \(|for \(|<\/?[a-z][\w-]*[ >/])|\S+@\S+[^\n]*[%$#]\s/;
const MIN_CODE_LINES = 2;

function validBlock(block) {
  if (block === null || typeof block !== "object" || !BLOCK_KINDS.has(block.kind)) return false;
  if (block.kind === "command") return typeof block.name === "string";
  if (block.kind === "task") return typeof block.summary === "string";
  return typeof block.text === "string";
}

function viaOf(item, parsed) {
  if (item.own === true) return null;
  if (typeof item.via === "string" && item.via !== "") return item.via;
  return parsed.via;
}

export function partsOf(item) {
  const text = typeof item?.text === "string" ? item.text : "";
  if (item?.pending === true) return { text, via: null, blocks: [] };
  const given = Array.isArray(item?.blocks) ? item.blocks.filter(validBlock) : [];
  if (given.length > 0) return { text, via: viaOf(item, { via: null }), blocks: given };
  const parsed = parseUserText(text);
  return { text: parsed.text, via: viaOf(item, parsed), blocks: parsed.blocks };
}

export function looksLikeCode(text) {
  const lines = String(text ?? "")
    .split("\n")
    .filter((line) => line.trim() !== "");
  if (lines.length < MIN_CODE_LINES) return false;
  if (lines.some((line) => line.trim().startsWith("```"))) return true;
  return lines.filter((line) => CODE_LINE.test(line)).length / lines.length >= CODE_RATIO;
}
