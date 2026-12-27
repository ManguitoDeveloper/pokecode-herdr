/** @import { PokeCode } from "../pokecode.js" */
import { panes } from "herdr";
import {
  bannerVisible,
  cardVisible,
  DEFAULT_BANNER_AT,
} from "../../../features/usage/components/card.js";
import { MOTION } from "../../../shared/theme/tokens.js";
import { limitsWithScreen } from "../../../features/usage/usage.model.js";
import { provideTools } from "../../../features/usage/controllers/tool-usage.js";
import {
  DEFAULT_ID,
  capable,
  harnessOf,
  harnessOfPane,
  mascotIdOf,
} from "../../../shared/lib/harness/harness.js";
import { chatIds, activeSpace } from "./active.js";

/** @param {PokeCode} shell */
export function syncUsage(shell) {
  if (!shell.ready) return;
  const page = shell.ui.open && shell.page === "usage";
  shell.usageWatch.sync(page || cardWanted(shell) || bannerWanted(shell), { page });
  provideTools(() => toolUsageNow(shell));
  syncToolWatches(shell, page);
}

/** @param {PokeCode} shell */
function syncToolWatches(shell, page) {
  for (const harness of shell.link?.state.hello?.quotaHarnesses ?? []) {
    if (harness === DEFAULT_ID) continue;
    const wanted = shell.clock.shown() && (page || leadLive(shell, harness));
    shell.usageWatch.sync(wanted, { page, harness });
  }
}

/** @param {PokeCode} shell */
function leadLive(shell, id) {
  const files = shell.game.claude?.().files ?? new Map();
  if ([...files.values()].some((file) => file.harness === id)) return true;
  return panes().some((pane) => harnessOfPane(pane)?.id === id);
}

/** @param {PokeCode} shell */
export function toolUsageNow(shell) {
  const { hello, quotas } = shell.link.state;
  return (hello?.harnesses ?? []).flatMap((id) => {
    const harness = harnessOf(id);
    if (id === DEFAULT_ID || !capable(harness, "usageQuota")) return [];
    const tracked = hello.quotaHarnesses.includes(id);
    if (!tracked && !leadLive(shell, id)) return [];
    const quota = quotas.get(id) ?? null;
    return [{ id, name: harness.name, mascot: mascotIdOf(harness), tracked, quota }];
  });
}

/** @param {PokeCode} shell */
export function bannerWanted(shell) {
  if (!shell.ui.open) return false;
  return bannerVisible(limitsNow(shell), shell.dismissedTier, usageOptions(shell).bannerAt);
}

/** @param {PokeCode} shell */
export function toggleUsage(shell) {
  if (shell.ui.open && shell.page === "usage") {
    shell.showPage("chat");
    return;
  }
  shell.showPage("usage");
}

/** @param {PokeCode} shell */
function cardWanted(shell) {
  if (shell.ui.bench.open) return false;
  return cardVisible({
    chatOpen: shell.ui.open,
    cardWhenHidden: shell.pokecode.usage?.cardWhenHidden !== false,
    limits: limitsNow(shell),
  });
}

/** @param {PokeCode} shell */
export function syncCard(shell) {
  if (!shell.ready) return;
  const wanted = cardWanted(shell);
  if (wanted === shell.cardUp) return;
  shell.cardUp = wanted;
  shell.cardOpacity = 0;
  shell.cx.notify();
  if (!wanted) return;
  shell.cx.timer.after(MOTION.fadeFrameMs, () => {
    shell.cardOpacity = 1;
    shell.cx.notify();
  });
}

/** @param {PokeCode} shell */
export function limitsNow(shell) {
  const { state } = shell.link;
  return limitsWithScreen(
    state.limits,
    shell.screenLimits.get(shell.watched) ?? null,
    state.hello?.account?.id ?? null
  );
}

/** @param {PokeCode} shell */
export function usageOptions(shell) {
  return {
    chatIds: chatIds(shell),
    dismissedTier: shell.dismissedTier,
    bannerAt: shell.pokecode.usage?.bannerAt ?? DEFAULT_BANNER_AT,
    limits: limitsNow(shell),
  };
}

/** @param {PokeCode} shell */
export function refreshChanges(shell) {
  if (!shell.clock.shown()) return;
  const space = activeSpace();
  let cwd = null;
  if (space?.machine === null && space.folder) cwd = space.folder;
  if (cwd !== null && !shell.changes.due(cwd)) return;
  shell.changes.refresh(cwd).then((changed) => {
    if (changed) shell.cx.notify();
  });
}
