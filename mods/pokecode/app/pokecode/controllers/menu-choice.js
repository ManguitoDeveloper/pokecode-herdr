/** @import { PokeCode } from "../pokecode.js" */
import { setShared, panes, pickFolder, home, machines, shared } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import {
  framedLook,
  kindIndex,
  kindOfView,
} from "../../../features/start-menu/utils/frame-picker.js";
import {
  PATH_KEY,
  DEFAULT_SPACE_KEY,
  pickValue,
  spaceOnFolder,
  folderValue,
  COPY,
  expandPath,
  FINDER_KEY,
  isFolder,
  startupReady,
  isLaunch,
  BOOT_KEY,
  refreshedValue,
  startupPlan,
  parseDefaultSpace,
} from "../../../features/sidebar/utils/default-space.js";
import { knownSpaces } from "./engine-link.js";

/** @param {PokeCode} shell */
export function chooseFrame(shell, kind, entry) {
  shell.look = framedLook(shell.look, { kind: kind.id, id: entry.key });
  shell.toggleLook("frame", { kind: kind.id, id: entry.key });
  shell.openFrameKinds(kindIndex(kind.id));
}

/** @param {PokeCode} shell */
export function leaveFrameView(shell) {
  if (shell.menu.view === PATH_KEY) {
    shell.openSpacePicker();
    return;
  }
  const kind = kindOfView(shell.menu.view);
  if (kind === null) {
    shell.closeMenu();
    return;
  }
  shell.openFrameKinds(kindIndex(kind.id));
}

/** @param {PokeCode} shell */
export function chooseDefaultSpace(shell, entry) {
  if (shell.pokecode.readOnlyHerdr !== true)
    setShared(DEFAULT_SPACE_KEY, pickValue(entry.key, knownSpaces(shell), panes()));
  shell.closeMenu();
}

/** @param {PokeCode} shell */
export function chooseFolder(shell, folder) {
  shell.closeMenu();
  if (shell.pokecode.readOnlyHerdr === true) return;
  const existing = spaceOnFolder(folder, knownSpaces(shell), panes());
  setShared(DEFAULT_SPACE_KEY, folderValue(folder, existing));
  if (existing === null) shell.write("space.new", { folder, focus: true });
  if (existing !== null && !existing.active) shell.write("space.select", { id: existing.id });
}

/** @param {PokeCode} shell */
export async function chooseInFinder(shell) {
  try {
    const chosen = await pickFolder({ prompt: COPY.finderPrompt });
    if (chosen !== null) chooseFolder(shell, expandPath(chosen, home()) ?? chosen);
  } catch {
    return;
  }
}

/** @param {PokeCode} shell */
export function chooseDefaultRow(shell, entry) {
  if (entry.key === PATH_KEY) {
    shell.openPathField();
    return;
  }
  if (entry.key === FINDER_KEY) {
    chooseInFinder(shell);
    return;
  }
  chooseDefaultSpace(shell, entry);
}

/** @param {PokeCode} shell */
async function openSavedFolder(shell, folder) {
  if (!(await isFolder(exec, folder))) return;
  shell.write("space.new", { folder, focus: true });
}

/** @param {PokeCode} shell */
export function settleDefaultSpace(shell) {
  if (shell.defaultSettled) return;
  const listed = knownSpaces(shell);
  const unread = shell.boot === undefined || shell.aliveText === undefined;
  if (!startupReady(listed, machines(), shell.defaultWaits, unread)) {
    shell.defaultWaits += 1;
    return;
  }
  shell.defaultSettled = true;
  const place = { saved: savedSpace(), spaces: listed, panes: panes(), home: home() };
  const launch = isLaunch({
    boot: shell.boot ?? null,
    seenBoot: shared(BOOT_KEY),
    alive: shell.alive,
    now: Date.now(),
  });
  const refreshed =
    place.saved === null
      ? null
      : refreshedValue(place.saved, place.spaces, place.panes, place.home);
  const readOnly = shell.pokecode.readOnlyHerdr === true;
  if (shell.boot && !readOnly) setShared(BOOT_KEY, shell.boot);
  if (refreshed !== null && !readOnly) setShared(DEFAULT_SPACE_KEY, refreshed);
  const plan = startupPlan({ ...place, launch });
  if (plan?.kind === "select") shell.write("space.select", { id: plan.id });
  if (plan?.kind === "open") openSavedFolder(shell, plan.folder);
}

export function savedSpace() {
  return parseDefaultSpace(shared(DEFAULT_SPACE_KEY));
}
