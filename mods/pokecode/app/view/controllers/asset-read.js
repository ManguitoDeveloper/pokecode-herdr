import * as fs from "fs/promises";
import { readTextFile } from "herdr";
import { fieldIn, spriteIn } from "../../../shared/assets/assets.js";
import { GROUNDS_FILE, KITS_FILE, PLACEMENTS_FILE, STORE_FILES } from "../view.constants.js";
import { readJson, readWhole } from "./read-json.js";

async function readStores(base) {
  const teamPath = `${base}/.team.json`;
  const teamText = await readTextFile(teamPath);
  const stores = [];
  for (const [name, file] of Object.entries(STORE_FILES)) {
    const path = `${base}/${file}`;
    stores.push({ name, path, text: await readTextFile(path) });
  }
  return { teamPath, teamText, stores };
}

async function readIcons(base) {
  try {
    return await fs.readdir(spriteIn(base, "icons"));
  } catch {
    return [];
  }
}

async function readCamps(base) {
  return {
    kits: await readTextFile(`${base}/${KITS_FILE}`),
    grounds: await readTextFile(`${base}/${GROUNDS_FILE}`),
    placed: await readTextFile(`${base}/${PLACEMENTS_FILE}`),
  };
}

export async function readAssets(base, settled) {
  const config = await readJson(`${base}/config.json`);
  const { value: built, torn } = await readWhole(fieldIn(base, "maps.json"), settled);
  const sprites = await readWhole(spriteIn(base, "manifest.json"), settled);
  if (torn || sprites.torn) return null;
  const maps = built ?? (await readJson(`${base}/tools/fixtures/maps.sample.json`));
  if (!config || !maps) return null;
  return {
    config,
    maps,
    built,
    manifest: sprites.value,
    ...(await readStores(base)),
    icons: await readIcons(base),
    iconSizes: await readJson(spriteIn(base, "icons/sizes.json")),
    settings: await readJson(`${base}/pokecode.json`),
    camps: await readCamps(base),
  };
}
