const FRONT_MATTER_START = /^---[ \t]*$/;
const FRONT_MATTER_END = /^(---|\.\.\.)[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const CLOSING_HASHES = /[ \t]+#+$/;
const SETEXT_UNDERLINE = /^ {0,3}(=+|-{2,})[ \t]*$/;
const DEFINITION = /^ {0,3}\[([^\]]+)\]:[ \t]*(<[^>]*>|\S+)(?:[ \t]+"([^"]*)")?[ \t]*$/;
const PARAGRAPH_BLOCKER = /^( {4,}|\t| {0,3}([-*+][ \t]|\d+[.)][ \t]|>|\||<))/;
const IMAGE_LINE_START = /^ {0,3}\S/;
const SCHEME = /^([a-z][a-z0-9+.-]*:|\/\/)/i;

const DESTINATION = String.raw`(<[^>]*>|[^\s)]*)`;
const INLINE_IMAGE = String.raw`!\[([^\]]*)\]\(\s*${DESTINATION}(?:\s+"([^"]*)")?\s*\)`;
const LINKED_IMAGE = new RegExp(String.raw`\[${INLINE_IMAGE}\]\(\s*${DESTINATION}\s*\)`, "y");
const INLINE = new RegExp(INLINE_IMAGE, "y");
const REFERENCE = /!\[([^\]]*)\]\[([^\]]*)\]/y;
const HTML_IMAGE = /<img\b[^>]*>/y;

function matchAt(pattern, text, position) {
  pattern.lastIndex = position;
  return pattern.exec(text);
}

function destination(raw) {
  if (raw.startsWith("<") && raw.endsWith(">")) return raw.slice(1, -1);
  return raw;
}

function label(raw) {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

function makeImage(alt, src, title, href) {
  return { alt, src, title: title ?? null, href: href ?? null, remote: SCHEME.test(src) };
}

function htmlAttribute(tag, name) {
  const found = new RegExp(String.raw`\b${name}\s*=\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  if (!found) return null;
  return found[1] ?? found[2];
}

function imageAt(text, position, definitions) {
  const linked = matchAt(LINKED_IMAGE, text, position);
  if (linked) {
    const image = makeImage(linked[1], destination(linked[2]), linked[3], destination(linked[4]));
    return { image, end: LINKED_IMAGE.lastIndex };
  }
  const inline = matchAt(INLINE, text, position);
  if (inline)
    return {
      image: makeImage(inline[1], destination(inline[2]), inline[3]),
      end: INLINE.lastIndex,
    };
  const reference = matchAt(REFERENCE, text, position);
  if (reference) {
    const definition = definitions.get(label(reference[2] || reference[1]));
    if (!definition) return null;
    return {
      image: makeImage(reference[1], definition.src, definition.title),
      end: REFERENCE.lastIndex,
    };
  }
  const html = matchAt(HTML_IMAGE, text, position);
  if (!html) return null;
  const src = htmlAttribute(html[0], "src");
  if (!src) return null;
  return {
    image: makeImage(htmlAttribute(html[0], "alt") ?? "", src, htmlAttribute(html[0], "title")),
    end: HTML_IMAGE.lastIndex,
  };
}

function parseImages(line, definitions) {
  if (!IMAGE_LINE_START.test(line)) return null;
  const text = line.trim();
  const images = [];
  let position = 0;
  while (position < text.length) {
    if (/\s/.test(text[position])) {
      position += 1;
      continue;
    }
    const found = imageAt(text, position, definitions);
    if (!found) return null;
    images.push(found.image);
    position = found.end;
  }
  if (images.length === 0) return null;
  return images;
}

function frontMatterEnd(lines) {
  if (lines.length === 0 || !FRONT_MATTER_START.test(lines[0])) return -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (FRONT_MATTER_END.test(lines[index])) return index;
  }
  return -1;
}

function fenceOpener(line) {
  const found = FENCE.exec(line);
  if (!found) return null;
  const marker = found[1];
  if (marker[0] === "`" && found[2].includes("`")) return null;
  return { marker, lang: found[2].trim().split(/\s+/)[0].toLowerCase() };
}

function fenceCloses(line, marker) {
  const found = FENCE.exec(line);
  if (!found || found[2].trim() !== "") return false;
  return found[1][0] === marker[0] && found[1].length >= marker.length;
}

function fenceSegment(lines, from, opener) {
  let close = from + 1;
  while (close < lines.length && !fenceCloses(lines[close], opener.marker)) close += 1;
  const last = Math.min(close, lines.length - 1);
  const kind = opener.lang === "mermaid" ? "mermaid" : "code";
  const segment = {
    kind,
    text: lines.slice(from + 1, close).join("\n"),
    line: from + 1,
    end: last + 1,
  };
  if (kind === "code") segment.lang = opener.lang;
  return segment;
}

function scanBlocks(lines) {
  const blocks = [];
  let rows = [];
  const flush = () => {
    if (rows.length > 0) blocks.push({ type: "rows", rows });
    rows = [];
  };
  let index = 0;
  const frontEnd = frontMatterEnd(lines);
  if (frontEnd > 0) {
    const text = lines.slice(1, frontEnd).join("\n");
    blocks.push({
      type: "segment",
      segment: { kind: "frontmatter", text, line: 1, end: frontEnd + 1 },
    });
    index = frontEnd + 1;
  }
  while (index < lines.length) {
    const opener = fenceOpener(lines[index]);
    if (!opener) {
      rows.push({ text: lines[index], line: index + 1 });
      index += 1;
      continue;
    }
    flush();
    const segment = fenceSegment(lines, index, opener);
    blocks.push({ type: "segment", segment });
    index = segment.end;
  }
  flush();
  return blocks;
}

function collectDefinitions(blocks) {
  const definitions = new Map();
  for (const block of blocks) {
    if (block.type !== "rows") continue;
    for (const row of block.rows) {
      const found = DEFINITION.exec(row.text);
      if (found)
        definitions.set(label(found[1]), { src: destination(found[2]), title: found[3] ?? null });
    }
  }
  return definitions;
}

function headingText(raw) {
  const text = (raw ?? "").replace(CLOSING_HASHES, "").trim();
  if (/^#+$/.test(text)) return "";
  return text;
}

function splitRows(rows, definitions, out) {
  let buffer = [];
  let paragraph = -1;
  const flush = () => {
    while (buffer.length > 0 && buffer[0].text.trim() === "") buffer.shift();
    while (buffer.length > 0 && buffer[buffer.length - 1].text.trim() === "") buffer.pop();
    if (buffer.length > 0) {
      out.push({
        kind: "md",
        text: buffer.map((row) => row.text).join("\n"),
        line: buffer[0].line,
        end: buffer[buffer.length - 1].line,
      });
    }
    buffer = [];
    paragraph = -1;
  };
  for (const row of rows) {
    if (row.text.trim() === "") {
      buffer.push(row);
      paragraph = -1;
      continue;
    }
    if (DEFINITION.test(row.text)) continue;
    const atx = ATX.exec(row.text);
    if (atx) {
      flush();
      out.push({
        kind: "heading",
        level: atx[1].length,
        text: headingText(atx[2]),
        line: row.line,
      });
      continue;
    }
    const underline = SETEXT_UNDERLINE.exec(row.text);
    if (underline && paragraph >= 0) {
      const lines = buffer.slice(paragraph);
      buffer = buffer.slice(0, paragraph);
      flush();
      const level = underline[1][0] === "=" ? 1 : 2;
      out.push({
        kind: "heading",
        level,
        text: lines.map((line) => line.text.trim()).join(" "),
        line: lines[0].line,
      });
      continue;
    }
    const images = parseImages(row.text, definitions);
    if (images) {
      flush();
      for (const image of images) out.push({ kind: "image", ...image, line: row.line });
      continue;
    }
    buffer.push(row);
    if (PARAGRAPH_BLOCKER.test(row.text)) {
      paragraph = -1;
    } else if (paragraph < 0) {
      paragraph = buffer.length - 1;
    }
  }
  flush();
}

export function splitMarkdown(text) {
  const lines = String(text ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  const blocks = scanBlocks(lines);
  const definitions = collectDefinitions(blocks);
  const out = [];
  for (const block of blocks) {
    if (block.type === "segment") {
      out.push(block.segment);
      continue;
    }
    splitRows(block.rows, definitions, out);
  }
  return out;
}
