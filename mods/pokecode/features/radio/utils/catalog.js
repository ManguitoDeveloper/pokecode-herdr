import { RADIO_MAP } from "./map.data.js";
import { RADIO_CATEGORIES } from "./taxonomy.data.js";

const REGION_BY_GENERATION = Object.freeze({
  1: "kanto",
  2: "johto",
  3: "hoenn",
  4: "sinnoh",
  5: "unova",
});
const REGIONAL = new Set([
  "towns",
  "routes",
  "caves",
  "buildings",
  "gyms",
  "bridges",
  "battle-frontier",
]);

const RENAMED = Object.freeze({
  title: { category: "story", sub: "openings" },
  bridges: { category: "routes", sub: null },
  "battle-frontier": { category: "facilities", sub: null },
  jingles: { category: "extras", sub: "jingles" },
  radio: { category: "extras", sub: "radio" },
  musicals: { category: "extras", sub: "games" },
  contests: { category: "extras", sub: "games" },
  minigames: { category: "extras", sub: "games" },
  entralink: { category: "extras", sub: null },
  "pokestar-studios": { category: "extras", sub: null },
});

const FILTER_KEYS = Object.freeze({
  title: ["story/openings"],
  bridges: ["routes/unova"],
  "battle-frontier": ["facilities"],
  jingles: ["extras/jingles"],
  radio: ["extras/radio"],
  musicals: ["extras/games"],
  contests: ["extras/games"],
  minigames: ["extras/games"],
});

const CATEGORY_BY_KEY = new Map(RADIO_CATEGORIES.map((category) => [category.key, category]));

const holds = (category, sub) =>
  CATEGORY_BY_KEY.get(category)?.subs.some((item) => item.key === sub) === true;

function renamedSub(renamed, old, generation) {
  if (renamed.sub !== null) return renamed.sub;
  if (REGIONAL.has(old)) return REGION_BY_GENERATION[generation] ?? null;
  return null;
}

export function upgradeHit(hit, generation) {
  const renamed = RENAMED[hit.category] ?? { category: hit.category, sub: null };
  if (!CATEGORY_BY_KEY.has(renamed.category)) return { category: hit.category, sub: null };
  let sub = null;
  if (hit.sub !== null) sub = hit.sub.slice(hit.category.length + 1);
  if (sub === null) sub = renamedSub(renamed, hit.category, generation);
  if (sub === null || !holds(renamed.category, sub))
    return { category: renamed.category, sub: null };
  return { category: renamed.category, sub: `${renamed.category}/${sub}` };
}

export const RADIO_CATALOG = Object.freeze({
  generations: RADIO_MAP.generations,
  titles: RADIO_MAP.titles,
  categories: RADIO_CATEGORIES,
  legacy: Object.freeze({ upgradeHit, filterKeys: FILTER_KEYS }),
});
