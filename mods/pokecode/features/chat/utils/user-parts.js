const HIDDEN = /^(?:system-reminder|local-command-caveat|ide_[a-z_]+)$/;
const SHOWN =
  /^(?:bash-input|bash-stdout|bash-stderr|local-command-stdout|local-command-stderr|task-notification)$/;
const COMMAND = /^command-(?:name|message|args)$/;
const OPENER = /<([a-z][a-z_-]{1,40})>/g;
const HC = /^<hc from="([^"<>\n]{1,40})"(?: reach="[^"<>\n]*")?>([\s\S]*)<\/hc>$/;
const PASTE =
  /^<pasted_content id="([\w-]{1,32})">\n?([\s\S]*?)\n?<\/pasted_content(?: id="\1")?>[ \t]*$/gm;
const SUMMARY = /<summary>([^<]{1,300})<\/summary>/;
const LEADING_BLANKS = /^(?:[ \t]*\n)+/;
const MAX_VIA = 24;
const MAX_PARSE = 262144;
const MAX_SUMMARY = 160;

function splitTags(text, wanted) {
  const parts = [];
  const missing = new Set();
  let from = 0;
  let reach = 0;
  for (const open of text.matchAll(OPENER)) {
    const name = open[1];
    if (open.index < reach || !wanted.test(name) || missing.has(name)) continue;
    const bodyAt = open.index + open[0].length;
    const close = text.indexOf(`</${name}>`, bodyAt);
    if (close === -1) {
      missing.add(name);
      continue;
    }
    parts.push({ text: text.slice(from, open.index) });
    parts.push({ name, body: text.slice(bodyAt, close) });
    reach = close + name.length + 3;
    from = reach;
  }
  parts.push({ text: text.slice(from) });
  return parts;
}

function withoutHidden(text) {
  return splitTags(text, HIDDEN)
    .map((part) => part.text ?? "")
    .join("");
}

function unwrapHc(text) {
  const found = HC.exec(text.trim());
  if (found === null || found[2].includes("</hc>")) return { text, via: null };
  return { text: found[2].trim(), via: found[1].trim().slice(0, MAX_VIA) };
}

function commandOf(text) {
  const tags = { name: null, args: "" };
  const rest = [];
  for (const part of splitTags(text, COMMAND)) {
    if (part.name === undefined) rest.push(part.text);
    if (part.name === "command-name") tags.name = part.body.trim().replace(/^\//, "");
    if (part.name === "command-args") tags.args = part.body.trim();
  }
  if (tags.name === null || tags.name === "") return null;
  return { name: tags.name, args: tags.args, rest: rest.join("").trim() };
}

function commandBlocks(text) {
  const trimmed = text.trim();
  if (trimmed === "") return [];
  const command = commandOf(trimmed);
  if (command === null) return [{ kind: "text", text: trimmed }];
  const blocks = [{ kind: "command", name: command.name, args: command.args }];
  if (command.rest !== "") blocks.push({ kind: "text", text: command.rest });
  return blocks;
}

function outputOf(stream) {
  return (body) => {
    if (body.trim() === "") return [];
    return [{ kind: "output", stream, text: body.replace(LEADING_BLANKS, "").trimEnd() }];
  };
}

function bashOf(body) {
  const text = body.trim();
  if (text === "") return [];
  return [{ kind: "bash", text }];
}

function taskOf(body) {
  const found = SUMMARY.exec(body);
  const summary = found === null ? "" : found[1].trim().slice(0, MAX_SUMMARY);
  if (summary === "") return [];
  return [{ kind: "task", summary }];
}

const TAG_BLOCKS = {
  "bash-input": bashOf,
  "bash-stdout": outputOf("stdout"),
  "bash-stderr": outputOf("stderr"),
  "local-command-stdout": outputOf("stdout"),
  "local-command-stderr": outputOf("stderr"),
  "task-notification": taskOf,
};

function textBlocks(text) {
  return splitTags(text, SHOWN).flatMap((part) => {
    if (part.name === undefined) return commandBlocks(part.text);
    return TAG_BLOCKS[part.name](part.body);
  });
}

function splitPastes(text) {
  const blocks = [];
  const senders = [];
  let from = 0;
  for (const match of text.matchAll(PASTE)) {
    blocks.push(...textBlocks(text.slice(from, match.index)));
    const inner = unwrapHc(match[2]);
    if (inner.via !== null) senders.push(inner.via);
    blocks.push({ kind: "paste", id: match[1], text: inner.text.trim() });
    from = match.index + match[0].length;
  }
  blocks.push(...textBlocks(text.slice(from)));
  return { blocks, senders };
}

const PLAIN = {
  text: (block) => block.text,
  paste: (block) => block.text,
  command: (block) => `/${block.name} ${block.args}`.trim(),
  bash: (block) => `!${block.text}`,
  output: (block) => block.text,
  task: (block) => `Background task finished: ${block.summary}`,
};

function senderOf(outer, senders) {
  if (outer.via !== null) return outer.via;
  return senders[0] ?? null;
}

export function parseUserText(raw) {
  const source = String(raw ?? "");
  if (source.length > MAX_PARSE) return { text: source.trim(), via: null, blocks: [] };
  const outer = unwrapHc(withoutHidden(source));
  const { blocks, senders } = splitPastes(outer.text);
  const via = senderOf(outer, senders);
  const relayed = blocks.length === 1 && blocks[0].kind === "paste" && senders.length === 1;
  const shown = relayed ? [{ kind: "text", text: blocks[0].text }] : blocks;
  const text = shown.map((block) => PLAIN[block.kind](block)).join("\n\n");
  const plain = shown.length === 1 && shown[0].kind === "text";
  return { text, via, blocks: plain ? [] : shown };
}
