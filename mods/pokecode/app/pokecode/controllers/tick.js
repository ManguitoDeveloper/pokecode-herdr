/** @import { PokeCode } from "../pokecode.js" */
import { notify } from "herdr";
import { attentionFor } from "../utils/attention.js";
import { ALIVE_EVERY_TICKS } from "../../../features/sidebar/utils/default-space.js";
import { writeHidden } from "../../../shared/lib/io/hidden.js";
import { safely } from "../../../shared/lib/io/safely.js";
import { SECOND_TICKS, RECONCILE_TICKS } from "../pokecode.constants.js";
import { PHASE } from "../../components/drag/drag.model.js";
import { noop } from "../utils/noop.js";
import { adoptLook } from "./look.js";
import { settleDefaultSpace } from "./menu-choice.js";
import { refreshChanges } from "./usage.js";
import { refreshTermChips } from "./dock.js";
import { refreshTerminal } from "./screen.js";
import { reconcile } from "./tabs.js";
import { watchWaiting } from "./typed-wait.js";

/** @param {PokeCode} shell */
export function watchLink(shell) {
  follow(shell, "status", () => noteChanges(shell));
  follow(shell, "limits", () => {
    shell.syncCard();
    shell.syncUsage();
  });
  follow(shell, "link", () => relinked(shell));
  follow(shell, "held", noop);
}

/** @param {PokeCode} shell */
function relinked(shell) {
  shell.usageWatch.reset();
  shell.syncUsage();
}

/** @param {PokeCode} shell */
export function follow(shell, topic, work) {
  shell.cx.spawn(async (task) => {
    for (
      let seen = 0, version;
      (version = await shell.link.next(topic, seen)) !== null;
      seen = version
    ) {
      safely("follow", work);
      safely("follow", () => shell.syncChildren());
      task.notify();
    }
  });
}

/** @param {PokeCode} shell */
export function noteChanges(shell) {
  const shown = shell.ui.open && shell.page === "chat";
  const current = shell.active().chat;
  for (const change of shell.link.changes()) {
    const found = attentionFor(change.before, change.after, {
      shown: shown && change.chat === current,
    });
    if (found === null || shell.pokecode.readOnlyHerdr === true) continue;
    notify({
      title: found.title,
      body: found.body,
      level: found.level,
      ...(found.action === null ? {} : { action: found.action }),
    });
  }
}

/** @param {PokeCode} shell */
export function pending(shell) {
  return (
    shell.expected !== null ||
    shell.swapping ||
    shell.gate.candidate !== shell.gate.terminal ||
    shell.dragHub.state().phase !== PHASE.idle ||
    Date.now() < shell.focusRule.until
  );
}

/** @param {PokeCode} shell */
export function tick(shell, step = 1) {
  const before = shell.ticks;
  shell.ticks += step;
  const crossed = (every) => Math.floor(shell.ticks / every) > Math.floor(before / every);
  safely("tick", () => shell.dragHub.sweep());
  safely("tick", () => shell.syncChildren());
  if (!crossed(SECOND_TICKS)) return;
  safely("late-read", () => {
    for (const source of shell.lateReads ?? []) source.retry();
  });
  safely("look", () => adoptLook(shell));
  safely("default-space", () => settleDefaultSpace(shell));
  if (crossed(ALIVE_EVERY_TICKS)) safely("alive", () => stampAlive(shell));
  safely("card", () => shell.syncCard());
  safely("usage", () => shell.syncUsage());
  safely("radio", () => shell.syncRadio());
  safely("changes", () => refreshChanges(shell));
  safely("chips", () => refreshTermChips(shell));
  safely("terminal", () => refreshTerminal(shell));
  safely("waiting", () => watchWaiting(shell));
  if (crossed(RECONCILE_TICKS)) safely("reconcile", () => reconcile(shell));
}

/** @param {PokeCode} shell */
export function stampAlive(shell) {
  if (shell.pokecode.readOnlyHerdr === true || shell.aliveText === undefined) return;
  const text = `${Date.now()}\n`;
  const known = shell.aliveText;
  shell.aliveText = text;
  writeHidden(shell.alivePath, text, known);
}
