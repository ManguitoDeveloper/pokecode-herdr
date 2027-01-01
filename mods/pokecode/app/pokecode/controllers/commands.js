/** @import { PokeCode } from "../pokecode.js" */
import { run } from "herdr";
import { keyCommand, HERDR_FALLBACKS } from "../../../features/bench/link.js";
import { COMMANDS } from "../pokecode.registry.js";
import { guarded } from "../../../shared/lib/clock/one-shot.js";

const QUEUE_LIMIT = 8;
const TWIN_MS = 150;

/** @param {PokeCode} shell */
export function command(shell, name, cx) {
  if (!shell.ready) {
    shell.keyProbe.note(name, "queued", { bench: shell.bench !== null });
    shell.queued = [...shell.queued, { name, cx }].slice(-QUEUE_LIMIT);
    return;
  }
  const key = keyCommand(name);
  if (key !== null) {
    benchKey(shell, key);
    return;
  }
  shell.keyProbe.note(name, "command", null);
  const failed = guarded(() => COMMANDS[name]?.(shell, cx));
  if (failed !== null) console.error(failed.error);
}

/** @param {PokeCode} shell */
export function runQueued(shell) {
  const waiting = shell.queued;
  shell.queued = [];
  for (const { name, cx } of waiting) command(shell, name, cx);
}

/** @param {PokeCode} shell */
export function benchKey(shell, key, source = "command") {
  const at = Date.now();
  const last = shell.lastBenchKey;
  if (last.key === key && last.source !== source && at - last.at < TWIN_MS) return;
  shell.lastBenchKey = { key, at, source };
  const present = shell.bench !== null;
  const view = shell.benchBridge.state();
  const taken = present && shell.benchBridge.take(key);
  shell.keyProbe.note(`bench-${key}${suffixOf(source)}`, takenLabel(taken), {
    bench: present,
    view,
  });
  if (taken) return;
  const fallback = HERDR_FALLBACKS[key];
  if (fallback === undefined || shell.pokecode.readOnlyHerdr === true) return;
  run(fallback.command, fallback.args);
}

function suffixOf(source) {
  if (source === "action") return "@action";
  return "";
}

function takenLabel(taken) {
  if (taken) return "taken";
  return "refused";
}
