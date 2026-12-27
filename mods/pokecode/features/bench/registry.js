import * as explorer from "./explorer.js";
import * as scm from "./scm.js";
import * as gallery from "./gallery.js";
import { HINTS as LIST_HINTS, PANEL_HINTS, PokedexEntry, PokedexList } from "./github.js";
import * as containers from "./containers.js";
import * as diffpanel from "./diffpanel.js";
import * as editorpanel from "./editorpanel.js";
import * as mdpanel from "./mdpanel.js";
import * as imagepanel from "./imagepanel.js";
import * as graphpanel from "./graphpanel.js";
import * as problemspanel from "./problemspanel.js";
import * as palette from "./palette.js";
import iconMap from "./iconmap.js";
import { pickIcon } from "./iconpick.js";
import { VIEW_META } from "./benchmodel.js";

const github = { default: PokedexList, HINTS: LIST_HINTS };
const pullRequest = { default: PokedexEntry, HINTS: PANEL_HINTS };

export const VIEW_MODULES = { explorer, scm, gallery, github, containers };

const PANEL_MODULES = {
  diff: diffpanel,
  code: editorpanel,
  markdown: mdpanel,
  image: imagepanel,
  graph: graphpanel,
  problems: problemspanel,
  pr: pullRequest,
};

export const PALETTE_MODULE = palette;

const KIND_ICONS = { graph: "git", problems: "folder-error", pr: "folder-github" };

export function panelModule(request) {
  if (request.kind === "view") return VIEW_MODULES[request.view];
  return PANEL_MODULES[request.kind] ?? null;
}

export function hintsOf(module) {
  return module?.HINTS ?? [];
}

export function tabIconId(request) {
  if (request.kind === "view") return VIEW_META[request.view].icon;
  if (KIND_ICONS[request.kind] !== undefined) return KIND_ICONS[request.kind];
  return pickIcon(request.path ?? "", "file", false, iconMap);
}
