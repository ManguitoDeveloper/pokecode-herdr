/** @import PokeCodeView from "../view.js" */
import * as fs from "fs/promises";
import { home, readTextFile } from "herdr";
import { exec, watchFolder } from "../../../shared/lib/io/commands.js";
import {
  knownTranscripts,
  pendingTranscripts,
  readOwnSession,
  registryDir,
  retryDelay,
  sameClaude,
  scanClaudeSessions,
} from "../utils/claude-sessions.js";
import { mergeLeads } from "../utils/harness-sessions.js";
import { refreshAgentTypes } from "./agent-types.js";

/** @param {PokeCodeView} view */
export function watchClaude(view, cx) {
  if (view.claudeWatching) return;
  view.claudeWatching = true;
  cx.spawn(async (cx) => {
    try {
      for (;;) {
        await watchFolder(registryDir(home()));
        scanClaude(view, cx);
      }
    } catch {
      view.claudeWatching = false;
    }
  });
}

/** @param {PokeCodeView} view */
export function scanClaude(view, cx, sweep = false) {
  if (view.claudeScanning) {
    view.claudeAgain = true;
    return;
  }
  view.claudeScanning = true;
  cx.spawn(async (cx) => {
    let changed = false;
    let failed = false;
    try {
      if (view.ownSession === undefined) view.ownSession = await readOwnSession(exec);
      const found = await scanClaudeSessions({
        home: home(),
        readdir: fs.readdir,
        readFile: readTextFile,
        exec,
        sweep,
        known: knownTranscripts(view.claudeFiles),
        session: view.ownSession,
      });
      changed = !view.claudeScanned || !sameClaude(view.claudeFiles, found);
      view.claudeScanned = true;
      if (changed) {
        view.claudeFiles = found;
        view.leadFiles = mergeLeads(view);
      }
    } catch {
      failed = true;
    } finally {
      view.claudeScanning = false;
    }
    if (changed) cx.notify();
    if (changed) view.pc?.syncChildren();
    if (changed) refreshAgentTypes(view, cx);
    retryClaude(view, cx, failed);
  });
}

/** @param {PokeCodeView} view */
function retryClaude(view, cx, failed) {
  const slow = failed || pendingTranscripts(view.claudeFiles);
  const again = view.claudeAgain;
  view.claudeAgain = false;
  if (!slow) view.claudeStep = 0;
  if (!slow && !again) return;
  if (view.claudeRetry) return;
  const delay = retryDelay(slow ? view.claudeStep : 0);
  if (slow) view.claudeStep += 1;
  view.claudeRetry = cx.timer.after(delay, (cx) => {
    view.claudeRetry = null;
    scanClaude(view, cx);
  });
}
