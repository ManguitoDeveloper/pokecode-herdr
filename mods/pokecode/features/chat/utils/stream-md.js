const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const LIST_ITEM = /^ {0,3}([-*+]|\d{1,9}[.)])\s/;
const INDENTED = /^( {2,}|\t)\S/;
const MARKER_START = /^ {0,3}([-*+]|\d{1,9}[.)]?)$/;

function isBlank(line) {
  return line.trim() === "";
}

function fenceAfter(fence, line) {
  if (fence === null) {
    const opening = FENCE.exec(line);
    if (opening === null) return null;
    return { char: opening[1][0], size: opening[1].length };
  }
  const text = line.trim();
  const closing = text.length >= fence.size && text === fence.char.repeat(text.length);
  if (closing) return null;
  return fence;
}

function continuesBlock(first, next) {
  if (!LIST_ITEM.test(first)) return false;
  return LIST_ITEM.test(next) || INDENTED.test(next);
}

function undecided(first, partial) {
  return LIST_ITEM.test(first) && MARKER_START.test(partial);
}

function nextContentLine(lines, from) {
  let at = from;
  while (at < lines.length && isBlank(lines[at])) at += 1;
  return at;
}

export function splitStreaming(markdown) {
  const lines = markdown.split("\n");
  const complete = lines.length - 1;
  const frozen = [];
  let blockStart = 0;
  let fence = null;
  let index = 0;
  while (index < complete) {
    const line = lines[index];
    fence = fenceAfter(fence, line);
    if (fence !== null || !isBlank(line)) {
      index += 1;
      continue;
    }
    if (index === blockStart) {
      blockStart += 1;
      index += 1;
      continue;
    }
    const next = nextContentLine(lines, index);
    if (next >= lines.length) break;
    if (next === complete && undecided(lines[blockStart], lines[next])) break;
    if (!continuesBlock(lines[blockStart], lines[next])) {
      frozen.push(lines.slice(blockStart, index).join("\n"));
      blockStart = next;
    }
    index = next;
  }
  return { frozen, tail: lines.slice(blockStart).join("\n") };
}
