import { spritePath, uiPath } from "../../../assets/assets.js";
import { harnessOfRecord, mascotIdOf } from "../../harness/harness.js";
import { mascotPicture } from "../../harness/mascot-art.js";
import { trainerVariant, walkers } from "../trainer.js";
import { POKEMON_PORTRAITS, TRAINER_PORTRAITS } from "./portraits.data.js";

export const PORTRAIT_SIZE = 40;

const TILE_BY_MODE = Object.freeze({ dark: "night", light: "cream", bare: "bare" });
const ICON_SIZE = [36, 36];

function tileOf(kind, id, mode) {
  const tone = TILE_BY_MODE[mode] ?? TILE_BY_MODE.dark;
  return uiPath("portraits", `${kind}/${id}-${tone}@2x.png`);
}

export function pokemonPortrait(id, mode) {
  if (typeof id !== "string" || !POKEMON_PORTRAITS.has(id)) return null;
  return tileOf("pokemon", id, mode);
}

export function trainerPortrait(id, mode) {
  if (typeof id !== "string" || !TRAINER_PORTRAITS.has(id)) return null;
  return tileOf("trainer", id, mode);
}

export function sampleTile(mode, bare = false) {
  const [id] = [...POKEMON_PORTRAITS].sort();
  return pokemonPortrait(id, bare ? "bare" : mode);
}

export function portraitPair({ agent, manifest, keys, pick }) {
  const species = agent?.species ?? null;
  const lead = agent?.lead ?? null;
  const roster = manifest?.trainer?.roster;
  let trainer = null;
  if (lead !== null) {
    const order = keys.includes(lead) ? keys : [...keys, lead];
    const id = trainerVariant(walkers(manifest), order, lead, pick, roster);
    if (id !== null && roster?.[id])
      trainer = {
        id,
        name: roster[id].name ?? null,
        walker: roster[id].walker === true,
        size: roster[id].walker ? roster[id].size : roster[id].portrait,
      };
  }
  if (species === null && trainer === null) return null;
  return {
    mascot: mascotIdOf(harnessOfRecord(agent)),
    species:
      species === null ? null : { id: species, name: manifest?.species?.[species]?.name ?? null },
    trainer,
  };
}

function trainerTile(trainer, mode) {
  const file = trainer.walker ? "still-0@half.png" : "portrait.png";
  return {
    kind: "trainer",
    name: trainer.name,
    framed: trainerPortrait(trainer.id, mode),
    bare: trainerPortrait(trainer.id, "bare"),
    fallback: { file: spritePath("trainer", `${trainer.id}/${file}`), size: trainer.size },
  };
}

function mascotTile(mascot) {
  const { path, size } = mascotPicture(mascot, "small");
  return { kind: "pokemon", name: null, framed: null, bare: null, fallback: { file: path, size } };
}

function pokemonTile(species, mode, mascot) {
  if (species === null) return mascotTile(mascot);
  return {
    kind: "pokemon",
    name: species.name,
    framed: pokemonPortrait(species.id, mode),
    bare: pokemonPortrait(species.id, "bare"),
    fallback: { file: spritePath(species.id, "icon@half.png"), size: ICON_SIZE },
  };
}

export function portraitTiles(pair, mode) {
  if (!pair) return [];
  const tiles = [pokemonTile(pair.species, mode, pair.mascot)];
  if (pair.trainer) tiles.push(trainerTile(pair.trainer, mode));
  return tiles;
}
