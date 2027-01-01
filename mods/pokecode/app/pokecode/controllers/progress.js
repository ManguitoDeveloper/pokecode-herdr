/** @import { PokeCode } from "../pokecode.js" */
import { panes } from "herdr";
import { chatActivity } from "../../../features/progress/utils/activity.js";
import { CHAT_MOD } from "../../../features/chat/utils/tabs.js";
import { createChatLookup } from "../../../features/progress/controllers/lookup.js";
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
  const identity = view.terminal?.identity;
  const session = view.terminal
    ? (identity?.session ?? identity?.resume ?? null)
    : (shell.link.state.summaries.get(view.chat)?.session ?? null);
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
    hasChat: presenceOf(shell, view) !== "none",
    engineSilent: watchOf(shell).lookup.silent(),
    mascot: view.chip?.mascot ?? DEFAULT_MASCOT,
    key: session ?? view.chat ?? "",
    helpers: progressHelpers(shell, view),
  };
}

const watches = new WeakMap();

/** @param {PokeCode} shell */
function watchOf(shell) {
  const known = watches.get(shell);
  if (known) return known;
  const lookup = createChatLookup({
    request: (op) => shell.link.request(op),
    timer: (ms, run) => shell.cx.timer.after(ms, run),
    onSilent: () => touch(shell),
    onFound: ({ chat, tab }) => {
      const summary = shell.link.state.summaries.get(chat);
      if (!summary) return;
      summary.tab = tab;
      touch(shell);
    },
  });
  const made = { lookup, drawn: "" };
  watches.set(shell, made);
  return made;
}

/** @param {PokeCode} shell */
function presenceOf(shell, view) {
  if (view.chip === null) return "none";
  if (view.terminal || shell.link.state.summaries.get(view.chat)) return "chat";
  const own = panes().filter((pane) => pane.tab === view.tab);
  if (own.some((pane) => pane.mod === CHAT_MOD)) return "engine";
  const reported =
    own.length > 0 && own.every((pane) => pane.mod !== undefined || pane.program?.key);
  return reported && view.chip.kind !== "claude" ? "none" : "pending";
}

/** @param {PokeCode} shell */
function followChat(shell, lookup, tab) {
  if (tab === null) {
    lookup.stop();
    return;
  }
  lookup.seek(tab, shell.link.status() === "up");
}

/** @param {PokeCode} shell */
export function syncProgress(shell, view) {
  if (!shell.ready || shell.progress === null) return;
  if (!shell.ui.open || shell.page !== "progress") {
    if (!shell.progress.active()) return;
    watchOf(shell).lookup.stop();
    shell.progress.stop();
    shell.progressModel = null;
    return;
  }
  const watch = watchOf(shell);
  const presence = presenceOf(shell, view);
  followChat(shell, watch.lookup, presence === "engine" ? view.tab : null);
  const drawn = `${presence} ${watch.lookup.silent()}`;
  if (drawn !== watch.drawn) {
    watch.drawn = drawn;
    shell.progressSeq += 1;
  }
  const summary = shell.link.state.summaries.get(view.chat);
  const activity = chatActivity(view, summary, view.chip !== null && presence !== "chat");
  shell.progress.select({ ...progressSession(shell, view), ...activity }).catch(noop);
  shell.progress.start().catch(noop);
}

/** @param {PokeCode} shell */
export function progressChanged(shell, model) {
  shell.progressModel = model;
  shell.progressSeq += 1;
  if (model !== null) touch(shell);
}
