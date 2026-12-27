const SPECIAL = /[\\`*_[\]()<>#+\-.!|~&=]/g;
const INDENT = /^[ \t]+/;
const TAB_WIDTH = 4;
const SPACE = " ";

function indented(line) {
  const lead = INDENT.exec(line)?.[0] ?? "";
  const width = [...lead].reduce((sum, char) => sum + (char === "\t" ? TAB_WIDTH : 1), 0);
  return SPACE.repeat(width) + line.slice(lead.length);
}

function lineOf(line) {
  if (line.trim() === "") return SPACE;
  return indented(line.replace(SPECIAL, "\\$&"));
}

export function plainMarkdown(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map(lineOf)
    .join("\\\n");
}

export function copiedText(text) {
  return text.replaceAll(SPACE, " ");
}
