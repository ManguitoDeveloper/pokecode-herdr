import { FRAMES } from "./frames.data.js";
import { SPEECH_FRAMES } from "./speech-frames.data.js";
import { PAPERS } from "./paper/paper.data.js";

export const WINDOWSKIN = "windowskin";
export const SPEECH = "speech";
export const CLASSIC = "classic";
export const PLAIN = "plain";
export const FOLLOW = "same";
export const ISLAND = "island";
export const PORTRAIT = "portrait";
export const TILE = "tile";
export const TAG = "tag";
export const STATUS = "status";
export const PAPER = "paper";
export const NO_PAPER = "none";
export const DEFAULT_UI_FRAME = "dp";
const DEFAULT_ANSWER_FRAME = "dp-3";

export const BUILTIN = "builtin";

export const GROUPS = Object.freeze([
  { id: BUILTIN, title: "Standard" },
  { id: "dp", title: "Diamond & Pearl" },
  { id: "pl", title: "Platinum" },
  { id: "hgss", title: "HeartGold & SoulSilver" },
  { id: "em", title: "Emerald" },
  { id: "frlg", title: "FireRed & LeafGreen" },
  { id: "rs", title: "Ruby & Sapphire" },
  { id: "ug", title: "Underground" },
  { id: "essentials", title: "Essentials" },
  { id: "indigo", title: "Indigo" },
  { id: "iberia", title: "Iberia" },
  { id: "insurgence", title: "Insurgence" },
  { id: "zeta", title: "Zeta" },
]);

const SPEECH_SECTIONS = GROUPS.filter((group) => group.id !== BUILTIN).map((group) => ({
  id: `${SPEECH}:${group.id}`,
  title: `Speech · ${group.title}`,
}));

const PAPER_SECTION = { id: "b2w2", title: "Black 2 & White 2" };

export const SECTIONS = Object.freeze([...GROUPS, PAPER_SECTION, ...SPEECH_SECTIONS]);

export function groupTitle(id) {
  return SECTIONS.find((section) => section.id === id)?.title ?? "";
}

const LEGACY_IDS = Object.freeze({ ui: Object.freeze({ 29: "dp", 30: "ug", 31: "goldskin" }) });

export function canonicalId(kindId, id) {
  return LEGACY_IDS[kindId]?.[id] ?? id;
}

const PAPER_FRAMES = PAPERS.map(({ id, label, group }) => ({ id, label, group }));

export const FAMILY_FRAMES = Object.freeze({
  [WINDOWSKIN]: FRAMES,
  [SPEECH]: SPEECH_FRAMES,
  [PAPER]: PAPER_FRAMES,
});

const SPEECH_IDS = new Set(SPEECH_FRAMES.map((frame) => frame.id));

export function familyOfFrame(id) {
  if (SPEECH_IDS.has(id)) return SPEECH;
  return WINDOWSKIN;
}

export const KINDS = Object.freeze([
  {
    id: "ui",
    label: "UI window",
    family: WINDOWSKIN,
    fallback: DEFAULT_UI_FRAME,
    extras: Object.freeze([]),
  },
  {
    id: "box",
    label: "Message box",
    family: SPEECH,
    fallback: CLASSIC,
    extras: Object.freeze([{ id: CLASSIC, label: "classic", group: BUILTIN }]),
  },
  {
    id: "answer",
    label: "Answers",
    family: SPEECH,
    fallback: DEFAULT_ANSWER_FRAME,
    extras: Object.freeze([{ id: PLAIN, label: "plain", group: BUILTIN }]),
  },
  {
    id: "mine",
    label: "Your messages",
    family: SPEECH,
    fallback: CLASSIC,
    extras: Object.freeze([{ id: CLASSIC, label: "classic", group: BUILTIN }]),
  },
  {
    id: ISLAND,
    label: "Mini-player",
    family: WINDOWSKIN,
    also: SPEECH,
    fallback: FOLLOW,
    extras: Object.freeze([
      { id: FOLLOW, label: "Same as PokeCode", short: "Same", group: BUILTIN },
    ]),
  },
  {
    id: PORTRAIT,
    label: "Portraits",
    family: WINDOWSKIN,
    also: SPEECH,
    fallback: TILE,
    extras: Object.freeze([{ id: TILE, label: "Default", group: BUILTIN }]),
  },
  {
    id: TAG,
    label: "Map cards",
    family: WINDOWSKIN,
    also: SPEECH,
    fallback: STATUS,
    extras: Object.freeze([{ id: STATUS, label: "Default", group: BUILTIN }]),
  },
  {
    id: PAPER,
    label: "Markdown paper",
    family: PAPER,
    fallback: NO_PAPER,
    extras: Object.freeze([{ id: NO_PAPER, label: "None", group: BUILTIN }]),
  },
]);

export const DEFAULT_FRAMES = Object.freeze(
  Object.fromEntries(KINDS.map((kind) => [kind.id, kind.fallback]))
);

export function kindOf(id) {
  return KINDS.find((kind) => kind.id === id) ?? null;
}

function alsoFrames(kind) {
  if (kind.also === undefined) return [];
  return FAMILY_FRAMES[kind.also].map((frame) => ({
    ...frame,
    group: `${kind.also}:${frame.group}`,
  }));
}

export function choicesOf(kindId) {
  const kind = kindOf(kindId);
  if (kind === null) return [];
  return [...kind.extras, ...FAMILY_FRAMES[kind.family], ...alsoFrames(kind)];
}

const CHOICE_IDS = new Map(
  KINDS.map((kind) => [kind.id, new Set(choicesOf(kind.id).map((choice) => choice.id))])
);

export function isChoice(kindId, id) {
  return CHOICE_IDS.get(kindId)?.has(id) === true;
}

export function pickedSkin(frames, kindId) {
  const id = frames?.[kindId];
  if (id === undefined || id === kindOf(kindId)?.fallback || !isChoice(kindId, id)) return null;
  return { id, family: familyOfFrame(id) };
}

export function parseFrames(raw) {
  const found = {};
  for (const kind of KINDS) {
    const id = canonicalId(kind.id, raw?.[kind.id]);
    if (isChoice(kind.id, id)) found[kind.id] = id;
  }
  return found;
}

export function resolveFrames(...sources) {
  return Object.assign({}, DEFAULT_FRAMES, ...sources.map((source) => parseFrames(source)));
}

export function choiceLabel(kindId, id) {
  const choice =
    choicesOf(kindId).find((entry) => entry.id === id) ??
    choicesOf(kindId).find((entry) => entry.id === kindOf(kindId)?.fallback);
  return choice?.label ?? "";
}

export function choiceNote(kindId, id) {
  const choice = choicesOf(kindId).find((entry) => entry.id === id);
  return choice?.short ?? choiceLabel(kindId, id);
}

export function choiceIndex(kindId, id) {
  return Math.max(
    0,
    choicesOf(kindId).findIndex((choice) => choice.id === id)
  );
}
