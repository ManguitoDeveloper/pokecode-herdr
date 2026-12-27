/** @import { PokeCode } from "../pokecode.js" */
import { speciesFace } from "../../../features/sidebar/components/agents/agents.model.js";
import { DEFAULT_MASCOT } from "../../../shared/lib/harness/harness.js";
import { noop } from "../utils/noop.js";
import { touch } from "./frame.js";

/** @param {PokeCode} shell */
export function toggleProgress(shell) {
  if (shell.ui.open && shell.page === "progress") {
    shell.showPage("chat");
    return;
  }
  shell.showPage("progress");
}

/** @param {PokeCode} shell */
export function progressSession(shell, view) {
  const session =
    view.terminal?.identity?.session ??
    view.terminal?.session ??
    shell.link.state.summaries.get(view.chat)?.session ??
    null;
  return { session, terminal: view.terminal?.address ?? null };
}

/** @param {PokeCode} shell */
export function progressHelpers(shell, view) {
  const { session } = progressSession(shell, view);
  if (session === null) return [];
  const kinds = shell.game.kinds();
  return shell.game
    .helpers()
    .filter((helper) => helper.session === session && helper.status === "working")
    .map((helper) => {
      const face = speciesFace(helper, kinds);
      return {
        key: helper.key,
        label: helper.type ?? "",
        text: helper.text ?? "",
        time: helper.time ?? "",
        face: face.path === null ? null : { path: face.path },
      };
    });
}

/** @param {PokeCode} shell */
export function progressProps(shell, view) {
  const { session } = progressSession(shell, view);
  return {
    model: shell.progressModel,
    hasChat: view.chip !== null,
    mascot: view.chip?.mascot ?? DEFAULT_MASCOT,
    key: session ?? view.chat ?? "",
    helpers: progressHelpers(shell, view),
  };
}

/** @param {PokeCode} shell */
export function syncProgress(shell, view) {
  if (!shell.ready || shell.progress === null) return;
  if (!shell.ui.open || shell.page !== "progress") {
    if (!shell.progress.active()) return;
    shell.progress.stop();
    shell.progressModel = null;
    return;
  }
  shell.progress.select(progressSession(shell, view)).catch(noop);
  shell.progress.start().catch(noop);
}

/** @param {PokeCode} shell */
export function progressChanged(shell, model) {
  shell.progressModel = model;
  shell.progressSeq += 1;
  touch(shell);
}
