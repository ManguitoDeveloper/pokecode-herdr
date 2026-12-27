import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { slugOf } from "../../features/radio/radio.model.js";

const GAME_HEADING = /^## Gen (\d+) · (.+)$/;
const BOLD_LINE = /^\*\*([^*]+)\*\*\s*(.*)$/;
const SUB_SPLIT = /\s[–-]\s/;
const MAX_RANGE = 20;

const mergeKeyOf = (text) => slugOf(text.split(/[,&]/)[0]);

const capitalised = (text) => text.charAt(0).toUpperCase() + text.slice(1);

export function splitOutsideParens(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === "(") depth += 1;
    if (char === ")") depth = Math.max(0, depth - 1);
    if (char === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

const expandRange = (text) => {
  const match = /^(.*?)(\d+)\s*[–-]\s*(\d+)$/.exec(text);
  if (match === null) return [text];
  const from = Number(match[2]);
  const to = Number(match[3]);
  if (to <= from || to - from > MAX_RANGE) return [text];
  const out = [];
  for (let n = from; n <= to; n += 1) out.push(`${match[1]}${n}`);
  return out;
};

export function expandEntry(raw) {
  const text = raw
    .replace(/\s*★.*$/, "")
    .replace(/,\s*plus\b.*$/i, "")
    .replace(/\s+likely\s*$/i, "")
    .trim();
  const match = /^(.*?)\s*\(([^()]*)\)(.*)$/.exec(text);
  const alternatives = match !== null && /\/| and /.test(match[2]);
  if (!alternatives) return text === "" ? [] : [text];
  const base = `${match[1]}${match[3]}`.trim();
  const parts = match[2].split(/\s*\/\s*|\s+and\s+/).flatMap((part) => expandRange(part.trim()));
  return [base, ...parts.filter((part) => part !== "").map((part) => `${base} ${part}`)];
}

const parseHeading = (inner) => {
  const text = inner
    .replace(/:\s*$/, "")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .trim();
  const [parent, ...rest] = text.split(SUB_SPLIT);
  const sub = rest.join(" – ").trim();
  return { parent: parent.trim(), sub: sub === "" ? null : sub };
};

export function parseMap(markdown) {
  const generations = [];
  const categories = [];
  const titles = {};
  let game = null;
  let target = null;

  const categoryFor = (parent) => {
    const key = mergeKeyOf(parent);
    let category = categories.find((item) => item.key === key);
    if (category === undefined) {
      category = { key, label: parent, subs: [], inline: false };
      categories.push(category);
    }
    return category;
  };

  const openGroup = (parent, sub, inline) => {
    const category = categoryFor(parent);
    if (inline) category.inline = true;
    let subKey = null;
    if (sub !== null) {
      subKey = mergeKeyOf(sub);
      if (!category.subs.some((item) => item.key === subKey))
        category.subs.push({ key: subKey, label: capitalised(sub) });
    }
    const byCategory = titles[game] ?? (titles[game] = {});
    const groups = byCategory[category.key] ?? (byCategory[category.key] = []);
    let group = groups.find((item) => item.sub === subKey);
    if (group === undefined) {
      group = { sub: subKey, titles: [] };
      groups.push(group);
    }
    return group;
  };

  const add = (group, raw) => {
    for (const title of expandEntry(raw)) {
      if (!group.titles.includes(title)) group.titles.push(title);
    }
  };

  for (const line of markdown.split("\n")) {
    const heading = GAME_HEADING.exec(line);
    if (heading !== null) {
      const names = heading[2].split(" / ").map((name) => name.trim());
      const n = Number(heading[1]);
      game = `${n}-${slugOf(names.join(" "))}`;
      let generation = generations.find((item) => item.n === n);
      if (generation === undefined) {
        generation = { n, games: [] };
        generations.push(generation);
      }
      generation.games.push({ key: game, names });
      target = null;
      continue;
    }
    if (line.startsWith("## ")) {
      game = null;
      target = null;
      continue;
    }
    if (game === null) continue;
    const bold = BOLD_LINE.exec(line);
    if (bold !== null) {
      const inline = /:\s*$/.test(bold[1]);
      const { parent, sub } = parseHeading(bold[1]);
      target = openGroup(parent, sub, inline);
      if (inline) {
        for (const item of splitOutsideParens(bold[2])) add(target, item);
        target = null;
      }
      continue;
    }
    if (target !== null && line.startsWith("- ")) {
      add(target, line.slice(2));
      continue;
    }
    if (line.trim() === "") target = null;
  }

  const ordered = [
    ...categories.filter((item) => !item.inline),
    ...categories.filter((item) => item.inline),
  ];
  return {
    generations: generations.sort((a, b) => a.n - b.n),
    categories: ordered.map(({ key, label, subs }) => ({ key, label, subs })),
    titles,
  };
}

export function renderMap(map) {
  return `export const RADIO_MAP = ${JSON.stringify(map, null, 1)};\n`;
}

const here = dirname(fileURLToPath(import.meta.url));

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [source, target = join(here, "../../features/radio/utils/map.data.js")] =
    process.argv.slice(2);
  if (source === undefined) {
    process.stderr.write("usage: node mapgen.mjs <map.md> [map.data.js]\n");
    process.exit(2);
  }
  writeFileSync(target, renderMap(parseMap(readFileSync(source, "utf8"))));
}
