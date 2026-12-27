/** @import PokeCodeView from "../view.js" */
import * as fs from "fs/promises";
import { home, readTextFile } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import { regularFiles } from "../../../shared/lib/io/file-stats.js";
import { DEFAULT_ID, harnessOf } from "../../../shared/lib/harness/harness.js";
import { agentDirs, isAgentType, scanAgentTypes } from "../../../shared/lib/roster/agent-types.js";
import { TEAM_IDS } from "../../../shared/lib/roster/teams.js";
import { addKinds } from "./creatures.js";

const MAX_ROLE_BYTES = 262144;

/** @param {PokeCodeView} view */
function unseen(view, id, names) {
  const known = view.kindsByHarness[id];
  return names.filter((name) => isAgentType(name) && known[name] === undefined);
}

/**
 * @param {PokeCodeView} view
 * @param {{ agent?: string, type?: string | null, harness?: string | null }[]} helpers
 */
export function noteAgentTypes(view, helpers) {
  for (const id of TEAM_IDS) {
    const { builtinTypes } = harnessOf(id);
    const running = helpers.filter(
      (helper) => helper.agent !== undefined && (helper.harness ?? DEFAULT_ID) === id
    );
    const types = running.map((helper) => helper.type).filter((t) => !builtinTypes.includes(t));
    const names = unseen(view, id, types);
    if (names.length > 0) addKinds(view, names, id);
  }
}

/** @param {PokeCodeView} view */
function sessionCwds(view) {
  const cwds = [...view.leadFiles.values()].map((file) => file.cwd);
  return [...cwds, ...[...view.details.values()].map((helper) => helper.cwd)];
}

/** @param {PokeCodeView} view */
async function scanFor(view, id) {
  const [role] = harnessOf(id).roleFolders;
  const found = await scanAgentTypes({
    dirs: agentDirs(home(), sessionCwds(view), role.folder),
    suffix: role.suffix,
    readdir: fs.readdir,
    readFile: readTextFile,
    stat: (paths) => regularFiles(exec, paths, MAX_ROLE_BYTES),
    exists: id === DEFAULT_ID ? undefined : fs.exists,
    cache: view.agentFiles,
  });
  return unseen(view, id, found);
}

/** @param {PokeCodeView} view */
export function refreshAgentTypes(view, cx) {
  if (view.agentScanning) return;
  view.agentScanning = true;
  cx.spawn(async (cx) => {
    try {
      let added = false;
      for (const id of TEAM_IDS) {
        const names = await scanFor(view, id);
        if (names.length === 0) continue;
        addKinds(view, names, id);
        added = true;
      }
      if (added) cx.notify();
    } finally {
      view.agentScanning = false;
    }
  });
}
