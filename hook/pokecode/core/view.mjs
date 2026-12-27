import { homedir } from "node:os";
import { join } from "node:path";
import { readJson } from "./files.mjs";
import { leadId } from "./ids.mjs";

const UI_STATE = ".pokecode-ui.json";

export const viewState = () => {
  if (leadId() === null) return null;
  const base = process.env.HERDR_APP_HOME || join(homedir(), ".config", "herdr-app");
  const ui = readJson(join(base, "mods", "pokecode", UI_STATE));
  if (!ui || typeof ui !== "object") return null;
  return ui.open === true && ui.page === "progress" ? "shown" : "hidden";
};
