const DIAGRAM_HEIGHT = 280;
const IMAGE_HEIGHT = 220;
const HEADING_HEIGHT = 48;
const OTHER_HEIGHT = 30;
const TEXT_LINE = 22;
const TEXT_WIDTH = 90;
const TEXT_PAD = 8;
const CODE_LINE = 19;
const CODE_CHROME = 44;
const CODE_ROWS = 40;

function textHeight(segment) {
  const lines = segment.text
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / TEXT_WIDTH)), 0);
  return lines * TEXT_LINE + TEXT_PAD;
}

function codeHeight(segment) {
  const lines = Math.min(CODE_ROWS, segment.text.split("\n").length);
  return lines * CODE_LINE + CODE_CHROME;
}

const HEIGHT_BY_KIND = {
  heading: () => HEADING_HEIGHT,
  md: textHeight,
  code: codeHeight,
  frontmatter: codeHeight,
  mermaid: () => DIAGRAM_HEIGHT,
  image: () => IMAGE_HEIGHT,
};

/** @public */
export function estimateHeight(segment) {
  const estimate = HEIGHT_BY_KIND[segment.kind];
  if (estimate === undefined) return OTHER_HEIGHT;
  return estimate(segment);
}

export function flowOf(segments) {
  return segments.map((segment) => ({
    line: segment.line,
    diagram: segment.kind === "mermaid",
    height: estimateHeight(segment),
  }));
}

function lastSeen(flow, seen) {
  let last = -1;
  flow.forEach((block, index) => {
    if (block.diagram && seen.has(block.line)) last = index;
  });
  return last;
}

export function lookahead(flow, seen, room) {
  const last = lastSeen(flow, seen);
  const lines = [];
  if (last < 0) return lines;
  let below = 0;
  for (let index = last + 1; index < flow.length && below < room; index += 1) {
    if (flow[index].diagram) lines.push(flow[index].line);
    below += flow[index].height;
  }
  return lines;
}
