/** @import PokeCodeView from "../view.js" */
import * as fs from "fs/promises";
import { home, panes, readTextFile } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import { SHELL_GRACE_MS } from "../../../shared/lib/sessions/claude-tabs.js";
import { readOwnSession, sameClaude } from "../utils/claude-sessions.js";
import { mergeLeads, scanHarnessSessions } from "../utils/harness-sessions.js";
import { refreshAgentTypes } from "./agent-types.js";

/** @param {PokeCodeView} view */
async function ownSessionOf(view) {
  if (view.ownSession === undefined) view.ownSession = await readOwnSession(exec);
  return view.ownSession;
}

/** @param {PokeCodeView} view */
async function readOnce(view, recheck) {
  let found;
  try {
    found = await scanHarnessSessions({
      home: home(),
      dir: view.terminalsDir,
      readdir: fs.readdir,
      readFile: readTextFile,
      unlink: fs.unlink,
      exec,
      ownSession: () => ownSessionOf(view),
      proof: recheck ? null : view.harnessProof,
      cache: (view.harnessCache ??= new Map()),
    });
  } catch {
    view.harnessProof = null;
    return false;
  }
  view.harnessProof = found.proof;
  if (sameClaude(view.harnessFiles, found.files)) return false;
  view.harnessFiles = found.files;
  return true;
}

async function drain(view) {
  let changed = false;
  while (view.harnessAgain) {
    const recheck = view.harnessRecheck;
    view.harnessAgain = false;
    view.harnessRecheck = false;
    changed = (await readOnce(view, recheck)) || changed;
  }
  view.harnessReading = null;
  return changed;
}

/** @param {PokeCodeView} view */
export function readHarnesses(view, { recheck = false } = {}) {
  if (!view.terminalsDir) return Promise.resolve(false);
  view.harnessRecheck ||= recheck;
  view.harnessAgain = true;
  view.harnessReading ??= drain(view);
  return view.harnessReading;
}

export function sweepHarnesses(view, cx) {
  cx.spawn(async (cx) => {
    if (!(await readHarnesses(view, { recheck: true }))) return;
    view.leadFiles = mergeLeads(view);
    cx.notify();
    view.pc?.syncChildren();
    refreshAgentTypes(view, cx);
  });
}

/** @param {PokeCodeView} view */
function shellsWithRecord(view) {
  if (view.harnessFiles.size === 0) return new Set();
  const held = panes().filter(
    (pane) => pane.program?.shell === true && view.harnessFiles.has(pane.terminal)
  );
  return new Set(held.map((pane) => pane.terminal));
}

/** @param {PokeCodeView} view */
export function noteShellReturns(view) {
  const shells = shellsWithRecord(view);
  const returned = [...shells].some((terminal) => !view.harnessShells.has(terminal));
  view.harnessShells = shells;
  if (!returned) return;
  view.clock.after(0, (cx) => sweepHarnesses(view, cx));
  view.clock.after(SHELL_GRACE_MS, (cx) => {
    sweepHarnesses(view, cx);
    cx.notify();
    view.pc?.syncChildren();
  });
}
