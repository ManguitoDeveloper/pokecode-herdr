import { fieldRel } from "../../shared/assets/assets.js";

export const DONE_LINGER_MS = 90_000;
export const SWEEP_MS = 60_000;
export const COMMAND_RETRY_MS = 1000;
export const COALESCE_MS = 100;
export const DATA_MS = 500;
export const RESUME_GAP_MS = 2_000;
export const OUTSIDE = "outside";
export const GLIDE_TICK_MS = 16;
export const WIPE_TICK_MS = 16;
export const PAN_FRAME_MS = 16;
export const STORE_FILES = {
  map: ".maps-choice.json",
  trainer: ".trainers-choice.json",
  camp: ".camps-choice.json",
};
export const KITS_FILE = fieldRel("camps/kits.json");
export const GROUNDS_FILE = fieldRel(".camp-grounds.json");
export const PLACEMENTS_FILE = fieldRel("camps/placements.json");

export const WORLD_FIELDS = [
  "herd",
  "camera",
  "bubbles",
  "pulse",
  "cardId",
  "placed",
  "homed",
  "resized",
  "mask",
];
