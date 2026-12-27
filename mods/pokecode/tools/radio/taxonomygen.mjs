import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export function buildTaxonomy(taxonomy) {
  if (taxonomy.version !== 2) throw new Error("taxonomy version must be 2");
  const categories = taxonomy.categories.map(({ key, label, subs }) => ({
    key,
    label,
    subs: subs.map((sub) => ({ key: sub.key, label: sub.label })),
  }));
  const { idle, battle, victory, victoryAfter } = taxonomy.follow;
  return { categories, follow: { idle, battle, victory, victoryAfter } };
}

export function renderTaxonomy({ categories, follow }) {
  return `export const RADIO_CATEGORIES = ${JSON.stringify(categories, null, 1)};\n\nexport const RADIO_FOLLOW = ${JSON.stringify(follow, null, 1)};\n`;
}

const here = dirname(fileURLToPath(import.meta.url));

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [source, target = join(here, "../../features/radio/utils/taxonomy.data.js")] =
    process.argv.slice(2);
  if (source === undefined) {
    process.stderr.write("usage: node taxonomygen.mjs <taxonomy.json> [taxonomy.data.js]\n");
    process.exit(2);
  }
  writeFileSync(target, renderTaxonomy(buildTaxonomy(JSON.parse(readFileSync(source, "utf8")))));
}
