import {
  BUSY_OVERRIDE_PRIORITY,
  SOUND_EVENTS,
} from "../../shared/constants/sound-events.constants.js";
import { RADIO_FOLLOW } from "./utils/taxonomy.data.js";

export const OTHER = "other";
export const UNSORTED = "unsorted";
const PREV_RESTART_SECONDS = 3;
const HISTORY_CAP = 50;
export const FOLLOW_BATTLE_AFTER_MS = 3000;
export const FOLLOW_VICTORY_AFTER_MS = 15000;
export const DUCK_JINGLE = 0.15;
export const DUCK_HOOK = 0.4;

const FOLLOW_CATEGORIES = Object.freeze({
  idle: RADIO_FOLLOW.idle,
  battle: RADIO_FOLLOW.battle,
  victory: RADIO_FOLLOW.victory,
});

const GENERATION_EXTRAS = Object.freeze([
  { name: "FireRed", generation: 3 },
  { name: "LeafGreen", generation: 3 },
  { name: "HeartGold", generation: 4 },
  { name: "SoulSilver", generation: 4 },
]);

const COMBINING = /[̀-ͯ]/g;
const FOLD_GROUPS = [
  ["a", "àáâãäåāă"],
  ["c", "ç"],
  ["e", "èéêëē"],
  ["i", "ìíîïī"],
  ["n", "ñ"],
  ["o", "òóôõöō"],
  ["u", "ùúûüū"],
  ["y", "ýÿ"],
];
const FOLD = new Map(
  FOLD_GROUPS.flatMap(([base, letters]) => [...letters].map((letter) => [letter, base]))
);

const KEYWORD_RULES = [
  {
    category: "battle-frontier",
    test: /\bbattle (tower|arena|dome|factory|palace|pike|pyramid|arcade|hall|castle|frontier|subway)\b/,
  },
  { category: "battle", test: /\bbattle\b/ },
  { category: "victory", test: /\bvictory\b(?! road)/ },
  { category: "trainer-encounters", test: /\bappear\b/ },
  { category: "routes", test: /\broute\b/ },
  { category: "towns", test: /\b(town|cit(y|ie)|village|island)\b/ },
  { category: "title", test: /\b(title|opening)\b/ },
  { category: "jingles", test: /\b(obtained|received|level up|healed|evolution)\b/ },
];

const compareText = (a, b) => {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
};

const pushTo = (map, key, value) => {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
};

const unique = (list) => [...new Set(list)];

export function foldAccents(text) {
  const stripped = String(text).replace(COMBINING, "").toLowerCase();
  let out = "";
  for (const letter of stripped) out += FOLD.get(letter) ?? letter;
  return out;
}

export function slugOf(text) {
  return foldAccents(text)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const decode = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

export function displayTitle(text) {
  return decode(String(text))
    .replace(/^.*\//, "")
    .replace(/\.mp3$/i, "")
    .replace(/^\d{1,3}(\s*[.-]\s*|\s+)/, "")
    .replace(/\s*\(\d+\)\s*$/, "")
    .trim();
}

const stemWord = (word) => {
  if (word.length > 3 && /^[a-z]+s$/.test(word)) return word.slice(0, -1);
  return word;
};

export function titleKey(text) {
  const folded = foldAccents(displayTitle(text))
    .replace(/['’`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(a|the) /, "");
  return folded.split(" ").filter(Boolean).map(stemWord).join(" ");
}

export function baseKey(text) {
  return titleKey(displayTitle(text).split(/\s*\(|\s[–-]\s/)[0]);
}

const wordsOf = (text) =>
  foldAccents(text)
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

const isWordPrefix = (shorter, longer) => longer.startsWith(`${shorter} `);

export function generationLabel(key) {
  if (key === OTHER) return "Other";
  return `Gen ${key}`;
}

function buildIndex(map) {
  const sections = [];
  const names = [];
  const titleGenerations = new Map();
  const generationKeys = [];
  for (const generation of map.generations) {
    const generationKey = String(generation.n);
    generationKeys.push(generationKey);
    for (const game of generation.games) {
      const section = {
        key: game.key,
        generation: generationKey,
        full: new Map(),
        base: new Map(),
        list: [],
      };
      for (const [category, groups] of Object.entries(map.titles[game.key] ?? {})) {
        for (const group of groups) {
          const sub = group.sub === null ? null : `${category}/${group.sub}`;
          for (const title of group.titles) {
            const hit = { category, sub };
            const full = titleKey(title);
            const base = baseKey(title);
            pushTo(section.full, full, hit);
            pushTo(section.base, base, hit);
            section.list.push({ key: full, hit });
            for (const key of [full, base]) {
              const seen = titleGenerations.get(key) ?? new Set();
              seen.add(generationKey);
              titleGenerations.set(key, seen);
            }
          }
        }
      }
      sections.push(section);
      for (const name of game.names)
        names.push({ name, words: wordsOf(name), generation: generationKey, game: game.key });
    }
  }
  for (const extra of GENERATION_EXTRAS) {
    names.push({
      name: extra.name,
      words: wordsOf(extra.name),
      generation: String(extra.generation),
      game: null,
    });
  }
  names.sort((a, b) => b.words.length - a.words.length);
  const categories = new Map(map.categories.map((category) => [category.key, category]));
  return {
    sections,
    names,
    titleGenerations,
    generationKeys: [...generationKeys, OTHER],
    categories,
  };
}

const indexes = new WeakMap();

export function indexFor(map) {
  let index = indexes.get(map);
  if (index === undefined) {
    index = buildIndex(map);
    indexes.set(map, index);
  }
  return index;
}

export function nameClue(text, map) {
  const index = indexFor(map);
  const tokens = wordsOf(text);
  const used = new Array(tokens.length).fill(false);
  const hits = [];
  for (const entry of index.names) {
    const size = entry.words.length;
    for (let i = 0; i + size <= tokens.length; i += 1) {
      const free = used.slice(i, i + size).every((flag) => !flag);
      if (free && entry.words.every((word, offset) => tokens[i + offset] === word)) {
        used.fill(true, i, i + size);
        hits.push({ pos: i, entry });
      }
    }
  }
  if (hits.length === 0) return null;
  hits.sort((a, b) => a.pos - b.pos);
  const generations = unique(hits.map((hit) => hit.entry.generation));
  if (generations.length > 1) return null;
  return {
    generation: generations[0],
    games: unique(hits.map((hit) => hit.entry.game).filter((game) => game !== null)),
    names: unique(hits.map((hit) => hit.entry.name)),
  };
}

export function urlSlug(from) {
  if (typeof from !== "string") return null;
  const match = /\/(?:album|soundtracks)\/([^/]+)/.exec(from);
  if (match === null) return null;
  return match[1];
}

const fileTitle = (song) => displayTitle(song.rel);

const bracketed = (text) =>
  [...text.matchAll(/\(([^()]+)\)/g)]
    .map((match) => match[1].trim())
    .filter((part) => !/^\d+$/.test(part));

const candidatesOf = (song) => {
  const seen = new Set();
  const out = [];
  const texts = [fileTitle(song), song.title].filter(
    (text) => typeof text === "string" && text !== ""
  );
  for (const text of [...texts, ...texts.flatMap(bracketed)]) {
    const key = titleKey(text);
    if (key === "" || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
};

function clueOf(song, map) {
  const index = indexFor(map);
  if (typeof song.album === "string") {
    const clue = nameClue(song.album, map);
    if (clue !== null) return clue;
  }
  const slug = urlSlug(song.from);
  if (slug !== null) {
    const clue = nameClue(slug.replace(/-/g, " "), map);
    if (clue !== null) return clue;
  }
  for (const text of candidatesOf(song)) {
    for (const key of [titleKey(text), baseKey(text)]) {
      const seen = index.titleGenerations.get(key);
      if (seen !== undefined && seen.size === 1)
        return { generation: [...seen][0], games: [], names: [] };
    }
  }
  return null;
}

function groupFiles(songs) {
  const byCover = new Map();
  const loose = [];
  for (const song of songs) {
    if (typeof song.cover === "string") pushTo(byCover, song.cover, song);
    else loose.push(song);
  }
  const groups = [];
  for (const [cover, list] of byCover) {
    const tags = unique(list.map((song) => song.album).filter((tag) => typeof tag === "string"));
    if (tags.length < 2) {
      groups.push({ key: cover, cover, tag: tags[0] ?? null, songs: list });
      continue;
    }
    const split = tags.map((tag) => ({
      key: `${cover}~${slugOf(tag)}`,
      cover,
      tag,
      songs: list.filter((song) => song.album === tag),
    }));
    const biggest = split.reduce((best, next) =>
      next.songs.length > best.songs.length ? next : best
    );
    for (const song of list) {
      if (typeof song.album !== "string") biggest.songs.push(song);
    }
    groups.push(...split);
  }
  for (const song of loose) {
    const slug = urlSlug(song.from);
    let home = null;
    if (typeof song.album === "string") {
      home = groups.find((group) => group.tag === song.album) ?? null;
      if (home === null)
        home = { key: `tag~${slugOf(song.album)}`, cover: null, tag: song.album, songs: [] };
    } else if (slug !== null) {
      home = groups.find((group) => group.key === `url~${slug}`) ?? {
        key: `url~${slug}`,
        cover: null,
        tag: null,
        songs: [],
      };
    } else {
      home = groups.find((group) => group.key === "untagged") ?? {
        key: "untagged",
        cover: null,
        tag: null,
        songs: [],
      };
    }
    if (!groups.includes(home)) groups.push(home);
    home.songs.push(song);
  }
  return groups;
}

function mostCommon(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = null;
  for (const [value, count] of counts) {
    if (best === null || count > best.count) best = { value, count };
  }
  return best;
}

function summariseGroup(group, map) {
  const clues = group.songs.map((song) => clueOf(song, map)).filter((clue) => clue !== null);
  const counts = new Map();
  for (const clue of clues) counts.set(clue.generation, (counts.get(clue.generation) ?? 0) + 1);
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  let generation = OTHER;
  if (ranked.length > 0 && (ranked.length === 1 || ranked[0][1] > ranked[1][1]))
    generation = ranked[0][0];
  const games = unique(
    clues.filter((clue) => clue.generation === generation).flatMap((clue) => clue.games)
  );
  const tag = mostCommon(
    group.songs.map((song) => song.album).filter((value) => typeof value === "string")
  );
  let label = `${generationLabel(generation)} album`;
  const tagClue = tag === null ? null : nameClue(tag.value, map);
  if (tag !== null && tagClue !== null) label = tagClue.names.join(" / ");
  else if (tag !== null) label = tag.value;
  else {
    const named = clues.find((clue) => clue.names.length > 0);
    if (named !== undefined) label = named.names.join(" / ");
  }
  return { generation, games, label };
}

function lookup(sections, key, steps) {
  for (const step of steps) {
    const hits = [];
    for (const section of sections) hits.push(...step(section, key));
    if (hits.length > 0) return hits;
  }
  return [];
}

const exactStep = (section, key) => section.full.get(key) ?? [];
const baseStep = (section, key) => section.base.get(key) ?? [];
const prefixStep = (section, key) =>
  section.list
    .filter(
      (entry) =>
        isWordPrefix(key, entry.key) || (entry.key.includes(" ") && isWordPrefix(entry.key, key))
    )
    .map((entry) => entry.hit);

const resolveHits = (hits) => {
  const first = hits[0];
  const sameSub = hits.every((hit) => hit.category === first.category && hit.sub === first.sub);
  return { category: first.category, sub: sameSub ? first.sub : null };
};

function matchTitle(text, own, all) {
  const key = titleKey(text);
  const base = baseKey(text);
  const attempts = [
    [own, key, [exactStep, prefixStep]],
    [own, base, [exactStep, baseStep]],
    [all, key, [exactStep, prefixStep]],
    [all, base, [exactStep, baseStep]],
  ];
  const numbered = /^(.+) \d+$/.exec(key);
  if (numbered !== null) {
    attempts.push([own, numbered[1], [exactStep]]);
    attempts.push([all, numbered[1], [exactStep]]);
  }
  for (const [sections, lookupKey, steps] of attempts) {
    const hits = lookup(sections, lookupKey, steps);
    if (hits.length > 0) return resolveHits(hits);
  }
  return null;
}

function classifyTitles(texts, games, generation, map) {
  const index = indexFor(map);
  const own =
    games.length > 0
      ? index.sections.filter((section) => games.includes(section.key))
      : index.sections.filter(
          (section) => generation === OTHER || section.generation === generation
        );
  for (const text of texts) {
    const hit = matchTitle(text, own, index.sections);
    if (hit !== null) return hit;
  }
  for (const text of texts) {
    const key = titleKey(text);
    for (const rule of KEYWORD_RULES) {
      if (rule.test.test(key) && (index.categories.has(rule.category) || map.legacy !== undefined))
        return { category: rule.category, sub: null };
    }
  }
  return { category: UNSORTED, sub: null };
}

export const NO_OVERRIDES = Object.freeze({});

function overrideOf(overrides, label, song) {
  if (!Object.hasOwn(overrides, label)) return null;
  const table = overrides[label];
  for (const title of [fileTitle(song), song.title]) {
    if (typeof title !== "string" || title === "") continue;
    const key = titleKey(title);
    const value = Object.hasOwn(table, key) ? table[key] : null;
    if (typeof value !== "string") continue;
    const slash = value.indexOf("/");
    if (slash === -1) return { category: value, sub: null };
    return { category: value.slice(0, slash), sub: value };
  }
  return null;
}

function upgraded(hit, generation, map) {
  if (map.legacy === undefined) return hit;
  return map.legacy.upgradeHit(hit, generation);
}

export function classifyLibrary(entries, map, overrides = NO_OVERRIDES) {
  const songs = entries.map((entry) => ({ ...entry, id: entry.rel }));
  const albums = [];
  const placed = new Map();
  for (const group of groupFiles(songs)) {
    const summary = summariseGroup(group, map);
    albums.push({
      key: group.key,
      label: summary.label,
      generation: summary.generation,
      cover: group.cover,
      count: group.songs.length,
      games: summary.games,
    });
    for (const song of group.songs) {
      const texts = candidatesOf(song);
      const hit =
        overrideOf(overrides, summary.label, song) ??
        upgraded(
          classifyTitles(texts, summary.games, summary.generation, map),
          summary.generation,
          map
        );
      placed.set(song.id, {
        ...song,
        display: typeof song.title === "string" && song.title !== "" ? song.title : fileTitle(song),
        albumKey: group.key,
        generation: summary.generation,
        category: hit.category,
        sub: hit.sub,
      });
    }
  }
  return { songs: songs.map((song) => placed.get(song.id)), albums };
}

export function emptyFilter() {
  return { generations: [], albums: [], categories: [] };
}

export const isAllFilter = (filter) =>
  filter.generations.length === 0 && filter.albums.length === 0 && filter.categories.length === 0;

const subKeysOf = (map, parent) =>
  (indexFor(map).categories.get(parent)?.subs ?? []).map((sub) => `${parent}/${sub.key}`);

function presentSubs(library, map, parent) {
  const present = new Set(library.songs.map((song) => song.sub));
  return subKeysOf(map, parent).filter((key) => present.has(key));
}

const albumKeysOf = (library, generation) =>
  library.albums
    .filter((album) => album.generation === generation && album.count > 0)
    .map((album) => album.key);

function stateOf(parents, children, parent, kids, child) {
  if (child !== undefined) return children.has(child) || parents.has(parent) ? "checked" : "empty";
  if (parents.has(parent)) return "checked";
  const ticked = kids.filter((kid) => children.has(kid)).length;
  if (ticked === 0) return "empty";
  if (ticked === kids.length) return "checked";
  return "partial";
}

function toggleParentOf(parents, children, parent, kids) {
  const checked = stateOf(parents, children, parent, kids) === "checked";
  parents.delete(parent);
  for (const kid of kids) children.delete(kid);
  if (!checked) {
    parents.add(parent);
    for (const kid of kids) children.add(kid);
  }
}

function toggleChildOf(parents, children, parent, kids, child) {
  if (stateOf(parents, children, parent, kids, child) === "empty") {
    children.add(child);
    return;
  }
  const wasParent = parents.has(parent);
  parents.delete(parent);
  children.delete(child);
  if (wasParent) {
    for (const kid of kids) {
      if (kid !== child) children.add(kid);
    }
  }
}

function settleOf(parents, children, parent, kids) {
  if (kids.length === 0) return;
  if (parents.has(parent) || kids.every((kid) => children.has(kid))) {
    parents.add(parent);
    for (const kid of kids) children.add(kid);
  }
}

const generationKeysOf = (map) => indexFor(map).generationKeys;

function categoryKeysOf(library, map) {
  const present = new Set(library.songs.map((song) => song.category));
  const out = [];
  for (const category of map.categories) {
    if (present.has(category.key)) out.push(category.key);
  }
  if (present.has(UNSORTED)) out.push(UNSORTED);
  return out;
}

function workingSets(filter) {
  return {
    generations: new Set(filter.generations),
    albums: new Set(filter.albums),
    categories: new Set(filter.categories),
  };
}

function settleAll(sets, library, map) {
  for (const generation of generationKeysOf(map)) {
    settleOf(sets.generations, sets.albums, generation, albumKeysOf(library, generation));
  }
  for (const parent of categoryKeysOf(library, map)) {
    settleOf(sets.categories, sets.categories, parent, presentSubs(library, map, parent));
  }
}

function finish(sets, library, map) {
  settleAll(sets, library, map);
  const generations = generationKeysOf(map).filter((key) => sets.generations.has(key));
  const albums = library.albums.map((album) => album.key).filter((key) => sets.albums.has(key));
  const categoryOrder = [];
  for (const category of map.categories) {
    categoryOrder.push(category.key, ...subKeysOf(map, category.key));
  }
  categoryOrder.push(UNSORTED);
  return {
    generations,
    albums,
    categories: categoryOrder.filter((key) => sets.categories.has(key)),
  };
}

function currentKeys(keys, map) {
  const categories = indexFor(map).categories;
  const legacy = map.legacy?.filterKeys ?? {};
  const known = (key) => {
    const slash = key.indexOf("/");
    if (slash === -1) return key === UNSORTED || categories.has(key);
    return (
      categories.get(key.slice(0, slash))?.subs.some((sub) => sub.key === key.slice(slash + 1)) ===
      true
    );
  };
  const moved = (key) => {
    if (known(key)) return [key];
    if (Object.hasOwn(legacy, key)) return legacy[key];
    return [];
  };
  return keys.flatMap(moved);
}

export function normalizeFilter(filter, library, map) {
  return finish(
    workingSets({ ...filter, categories: currentKeys(filter.categories, map) }),
    library,
    map
  );
}

export function toggleGeneration(filter, generation, library, map) {
  const sets = workingSets(filter);
  toggleParentOf(sets.generations, sets.albums, generation, albumKeysOf(library, generation));
  return finish(sets, library, map);
}

export function toggleAlbum(filter, albumKey, library, map) {
  const album = library.albums.find((item) => item.key === albumKey);
  if (album === undefined) return normalizeFilter(filter, library, map);
  const sets = workingSets(filter);
  toggleChildOf(
    sets.generations,
    sets.albums,
    album.generation,
    albumKeysOf(library, album.generation),
    albumKey
  );
  return finish(sets, library, map);
}

export function toggleCategory(filter, key, library, map) {
  const sets = workingSets(filter);
  const slash = key.indexOf("/");
  if (slash === -1) {
    toggleParentOf(sets.categories, sets.categories, key, presentSubs(library, map, key));
    return finish(sets, library, map);
  }
  const parent = key.slice(0, slash);
  toggleChildOf(sets.categories, sets.categories, parent, presentSubs(library, map, parent), key);
  return finish(sets, library, map);
}

export function tickState(filter, kind, key, library, map) {
  const sets = workingSets(filter);
  if (kind === "generation")
    return stateOf(sets.generations, sets.albums, key, albumKeysOf(library, key));
  if (kind === "album") {
    const album = library.albums.find((item) => item.key === key);
    if (album === undefined) return "empty";
    return stateOf(
      sets.generations,
      sets.albums,
      album.generation,
      albumKeysOf(library, album.generation),
      key
    );
  }
  if (kind === "category")
    return stateOf(sets.categories, sets.categories, key, presentSubs(library, map, key));
  const parent = key.slice(0, key.indexOf("/"));
  return stateOf(sets.categories, sets.categories, parent, presentSubs(library, map, parent), key);
}

function filterParts(filter) {
  const generations = new Set(filter.generations);
  const albums = new Set(filter.albums);
  const categories = new Set(filter.categories);
  const inGeneration = (song) =>
    (generations.size === 0 && albums.size === 0) ||
    generations.has(song.generation) ||
    albums.has(song.albumKey);
  const inCategory = (song) =>
    categories.size === 0 ||
    categories.has(song.category) ||
    (song.sub !== null && categories.has(song.sub));
  return { inGeneration, inCategory, test: (song) => inGeneration(song) && inCategory(song) };
}

const generationOrder = (map) =>
  new Map(indexFor(map).generationKeys.map((key, position) => [key, position]));

export function sortSongs(songs, albums, map) {
  const order = generationOrder(map);
  const albumOrder = new Map(albums.map((album, position) => [album.key, position]));
  return [...songs].sort((a, b) => {
    const byGeneration = order.get(a.generation) - order.get(b.generation);
    if (byGeneration !== 0) return byGeneration;
    const byAlbum = albumOrder.get(a.albumKey) - albumOrder.get(b.albumKey);
    if (byAlbum !== 0) return byAlbum;
    const trackA = a.track ?? Infinity;
    const trackB = b.track ?? Infinity;
    if (trackA !== trackB) return trackA < trackB ? -1 : 1;
    return compareText(a.rel, b.rel);
  });
}

export function matchingIds(library, filter, map) {
  const { test } = filterParts(filter);
  return sortSongs(library.songs.filter(test), library.albums, map).map((song) => song.id);
}

export const countMatches = (library, filter) => {
  const { test } = filterParts(filter);
  return library.songs.filter(test).length;
};

const rowCount = (songs, inRow, other) => {
  const inside = songs.filter(inRow);
  return { total: inside.length, matching: inside.filter(other).length };
};

export function generationRows(library, filter, map) {
  const { inCategory } = filterParts(filter);
  const rows = [];
  for (const key of generationKeysOf(map)) {
    const counts = rowCount(library.songs, (song) => song.generation === key, inCategory);
    if (counts.total === 0) continue;
    const albums = library.albums
      .filter((album) => album.generation === key && album.count > 0)
      .map((album) => ({
        key: album.key,
        label: album.label,
        cover: album.cover,
        state: tickState(filter, "album", album.key, library, map),
        ...rowCount(library.songs, (song) => song.albumKey === album.key, inCategory),
      }));
    rows.push({
      key,
      label: generationLabel(key),
      state: tickState(filter, "generation", key, library, map),
      ...counts,
      albums,
    });
  }
  return rows;
}

export function categoryRows(library, filter, map) {
  const { inGeneration } = filterParts(filter);
  const rows = [];
  const labelOf = (key) =>
    key === UNSORTED ? "Unsorted" : indexFor(map).categories.get(key).label;
  for (const key of categoryKeysOf(library, map)) {
    const subs = presentSubs(library, map, key).map((sub) => ({
      key: sub,
      label: indexFor(map)
        .categories.get(key)
        .subs.find((item) => `${key}/${item.key}` === sub).label,
      state: tickState(filter, "sub", sub, library, map),
      ...rowCount(library.songs, (song) => song.sub === sub, inGeneration),
    }));
    rows.push({
      key,
      label: labelOf(key),
      state: tickState(filter, "category", key, library, map),
      ...rowCount(library.songs, (song) => song.category === key, inGeneration),
      subs,
    });
  }
  return rows;
}

const joinPlus = (items) => items.join(" + ");

function generationText(generations) {
  if (generations.length === 0) return "";
  if (generations.length >= 3) return `${generations.length} gens`;
  if (generations.includes(OTHER)) return joinPlus(generations.map(generationLabel));
  return `Gen ${joinPlus(generations)}`;
}

function generationPart(filter, library) {
  const extras = library.albums.filter(
    (album) => filter.albums.includes(album.key) && !filter.generations.includes(album.generation)
  );
  let albumText = "";
  if (extras.length === 1) albumText = extras[0].label;
  if (extras.length > 1) albumText = `${extras.length} albums`;
  return joinPlus([generationText(filter.generations), albumText].filter((part) => part !== ""));
}

function categoryPart(filter, map) {
  const index = indexFor(map);
  const units = [];
  for (const key of filter.categories) {
    const slash = key.indexOf("/");
    if (slash === -1) {
      units.push(key === UNSORTED ? "Unsorted" : (index.categories.get(key)?.label ?? key));
      continue;
    }
    const parent = key.slice(0, slash);
    if (filter.categories.includes(parent)) continue;
    const label =
      index.categories.get(parent)?.subs.find((sub) => `${parent}/${sub.key}` === key)?.label ??
      key;
    units.push(label);
  }
  if (units.length === 0) return "";
  if (units.length >= 3) return `${units.length} categories`;
  return joinPlus(units);
}

export function filterLabel({ mode, filter, library, map, follow }) {
  const generation = generationPart(filter, library);
  const categories = categoryPart(filter, map);
  if (mode === "follow")
    return ["Follow", generation === "" ? null : generation, follow ?? null]
      .filter((part) => part !== null)
      .join(" · ");
  const parts = [generation, categories].filter((part) => part !== "");
  if (parts.length === 0) return "All";
  return parts.join(" · ");
}

export function shuffleBag(ids, random, avoid = null) {
  const bag = [...ids];
  for (let i = bag.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  if (bag.length > 1 && bag[0] === avoid) {
    const j = 1 + Math.floor(random() * (bag.length - 1));
    [bag[0], bag[j]] = [bag[j], bag[0]];
  }
  return bag;
}

export const emptyQueue = () => ({ ids: [], pos: 0, history: [] });

export const currentOf = (queue) => queue.ids[queue.pos] ?? null;

function arrange(ids, current, shuffle, random) {
  if (current === null) {
    if (shuffle) return { ids: shuffleBag(ids, random), pos: 0 };
    return { ids: [...ids], pos: 0 };
  }
  const rest = ids.filter((id) => id !== current);
  if (shuffle) return { ids: [current, ...shuffleBag(rest, random, current)], pos: 0 };
  const at = ids.indexOf(current);
  if (at === -1) return { ids: [current, ...ids], pos: 0 };
  return { ids: [...ids], pos: at };
}

export function startQueue({ ids, current = null, shuffle, random, history = [] }) {
  return { ...arrange(ids, current, shuffle, random), history };
}

export function rebuildQueue(queue, { ids, shuffle, random }) {
  return startQueue({ ids, current: currentOf(queue), shuffle, random, history: queue.history });
}

const remember = (history, id) => (id === null ? history : [...history, id].slice(-HISTORY_CAP));

export function advanceQueue(queue, { ids, shuffle, random }) {
  const current = currentOf(queue);
  const history = remember(queue.history, current);
  if (queue.pos + 1 < queue.ids.length) {
    const pos = queue.pos + 1;
    return { queue: { ...queue, pos, history }, id: queue.ids[pos] };
  }
  if (ids.length === 0) return { queue: { ...queue, history }, id: null };
  const next = arrange(ids, null, shuffle, random);
  if (shuffle) next.ids = shuffleBag(ids, random, current);
  return { queue: { ...next, history }, id: next.ids[0] };
}

export function peekQueue(queue, { ids, shuffle }) {
  if (queue.pos + 1 < queue.ids.length) return queue.ids[queue.pos + 1];
  if (ids.length === 0 || shuffle) return null;
  return ids[0];
}

export function retreatQueue(queue, position) {
  const current = currentOf(queue);
  if (current === null) return { queue, id: null, restart: false };
  const previous = queue.history[queue.history.length - 1];
  if (position > PREV_RESTART_SECONDS || previous === undefined)
    return { queue, id: current, restart: true };
  return {
    queue: {
      ids: [previous, ...queue.ids.slice(queue.pos)],
      pos: 0,
      history: queue.history.slice(0, -1),
    },
    id: previous,
    restart: false,
  };
}

export const initialFollow = () => ({
  phase: "idle",
  since: 0,
  busySince: null,
  quietSince: null,
  battleSub: null,
});

export function followTick(follow, { working, now }) {
  if (follow.phase === "idle" || follow.phase === "victory") {
    if (working <= 0) return { follow: { ...follow, busySince: null }, change: null };
    const busySince = follow.busySince ?? now;
    if (now - busySince >= FOLLOW_BATTLE_AFTER_MS) {
      return {
        follow: { phase: "battle", since: now, busySince: null, quietSince: null, battleSub: null },
        change: "battle",
      };
    }
    return { follow: { ...follow, busySince }, change: null };
  }
  if (working > 0) return { follow: { ...follow, quietSince: null }, change: null };
  const quietSince = follow.quietSince ?? now;
  if (now - quietSince >= FOLLOW_VICTORY_AFTER_MS) {
    return {
      follow: {
        phase: "victory",
        since: now,
        busySince: null,
        quietSince: null,
        battleSub: follow.battleSub,
      },
      change: "victory",
    };
  }
  return { follow: { ...follow, quietSince }, change: null };
}

export function followSongEnded(follow, now) {
  if (follow.phase !== "victory") return { follow, change: null };
  return {
    follow: {
      phase: "idle",
      since: now,
      busySince: follow.busySince,
      quietSince: null,
      battleSub: null,
    },
    change: "idle",
  };
}

export function followPlayed(follow, song) {
  if (follow.phase !== "battle" || song === null) return follow;
  return { ...follow, battleSub: song.sub };
}

export function followIds(library, filter, phase, map, battleSub = null) {
  const poolOf = (categories) =>
    matchingIds(
      library,
      { generations: filter.generations, albums: filter.albums, categories },
      map
    );
  const after = phase === "victory" ? RADIO_FOLLOW.victoryAfter[battleSub] : undefined;
  if (after !== undefined) {
    const matched = poolOf([after]);
    if (matched.length > 0) return matched;
  }
  return poolOf(FOLLOW_CATEGORIES[phase]);
}

export function followAvailability(library, filter, map) {
  const counts = {};
  for (const phase of Object.keys(FOLLOW_CATEGORIES))
    counts[phase] = followIds(library, filter, phase, map).length;
  return { ...counts, available: counts.idle > 0 || counts.battle > 0 };
}

export function duckFor(event, file, ms) {
  const info = SOUND_EVENTS[event];
  if (info === undefined || info.instant === true) return null;
  const jingle = typeof file === "string" && (file.startsWith("ME/") || file.includes("/ME/"));
  if (jingle || info.priority >= BUSY_OVERRIDE_PRIORITY) return { level: DUCK_JINGLE, holdMs: ms };
  return { level: DUCK_HOOK, holdMs: ms };
}

export function mergeDuck(duck, next, now) {
  const until = now + next.holdMs;
  if (duck === null || duck.until <= now) return { level: next.level, until };
  return { level: Math.min(duck.level, next.level), until: Math.max(duck.until, until) };
}

export function duckedVolume(volume, duck, now) {
  if (duck === null || duck.until <= now) return volume;
  return volume * duck.level;
}
