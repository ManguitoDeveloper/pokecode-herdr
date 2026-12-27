import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { indexFor, titleKey } from "../../features/radio/radio.model.js";

const compare = (left, right) => {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
};

function validValue(row, map) {
  const category = indexFor(map).categories.get(row.category);
  if (category === undefined) throw new Error(`unknown category ${row.category}`);
  if (row.sub === null) return row.category;
  const key = row.sub.slice(row.category.length + 1);
  if (!row.sub.startsWith(`${row.category}/`) || !category.subs.some((sub) => sub.key === key))
    throw new Error(`unknown sub ${row.sub}`);
  return row.sub;
}

export function buildOverrides(categories, current, map) {
  const labels = new Map(current.songs.map((song) => [song.file, song.album]));
  const titles = new Map(current.songs.map((song) => [song.file, song.title]));
  const table = new Map();
  const put = (label, key, value) => {
    const albumTable = table.get(label) ?? new Map();
    if (albumTable.has(key) && albumTable.get(key) !== value)
      throw new Error(`conflict in ${label}: ${key}`);
    albumTable.set(key, value);
    table.set(label, albumTable);
  };
  for (const row of categories.songs) {
    const label = labels.get(row.file);
    if (label === undefined) throw new Error("a researched song is not in the current library");
    const value = validValue(row, map);
    for (const text of [row.file, row.title ?? titles.get(row.file)])
      put(label, titleKey(text), value);
  }
  const sorted = [...table].sort(([left], [right]) => compare(left, right));
  return Object.fromEntries(
    sorted.map(([label, albumTable]) => [
      label,
      Object.fromEntries([...albumTable].sort(([left], [right]) => compare(left, right))),
    ])
  );
}

export function renderOverrides(table) {
  return `export const RADIO_OVERRIDES = ${JSON.stringify(table, null, 1)};\n`;
}

const here = dirname(fileURLToPath(import.meta.url));

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [
    remapFile,
    currentFile,
    target = join(here, "../../features/radio/utils/overrides.data.js"),
  ] = process.argv.slice(2);
  if (remapFile === undefined || currentFile === undefined) {
    process.stderr.write(
      "usage: node overridesgen.mjs <remap.json> <current.json> [overrides.data.js]\n"
    );
    process.exit(2);
  }
  const { RADIO_CATALOG } = await import("../../features/radio/utils/catalog.js");
  const read = (file) => JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(
    target,
    renderOverrides(buildOverrides(read(remapFile), read(currentFile), RADIO_CATALOG))
  );
}
