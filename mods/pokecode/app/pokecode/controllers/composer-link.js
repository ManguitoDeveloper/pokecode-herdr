/** @import { PokeCode } from "../pokecode.js" */
import { home, panes, setShared, shared } from "herdr";
import {
  terminalMeta,
  promptsOf,
  pendingEntry,
  addPending,
  removePending,
  retextPending,
  unsentPending,
  uncheckedPending,
  settle,
} from "../../../features/terminal/utils/chat.js";
import { composerMeta } from "../pokecode.model.js";
import { harnessField } from "../../../shared/lib/sessions/claude-tabs.js";
import { spaceFolder } from "../../../shared/utils/space-folder.js";
import { chatOf, clearSuggestion } from "../../../shared/store/chat-state.js";
import { createDeliver } from "../../../features/terminal/controllers/send.js";
import { ATTACH_KEY, nextAttach } from "../../../features/composer/composer.model.js";
import { shownLook } from "./look.js";
import { measured, touch } from "./frame.js";
import { probeHc, isFreshTerminal, probeEffort } from "./engine-link.js";
import { activeSpace } from "./active.js";

import { holderFor } from "./typed-wait.js";

/** @param {PokeCode} shell */
export function composerProps(shell, active) {
  const { terminal } = active;
  const meta =
    terminal === null
      ? active.meta
      : terminalMeta({
          status: terminal.status,
          since: null,
          activity: null,
          session: terminal.session,
        });
  return {
    chat: terminal?.chat ?? active.chat,
    cwd: terminal?.cwd ?? active.meta?.cwd ?? defaultCwd(),
    link: shell.link,
    working: ["working", "starting"].includes(meta?.state),
    meta: composerMeta(guestModel(terminal, meta)),
    look: shownLook(shell),
    footer: false,
    askHub: shell.askHub,
    onLeave: () => shell.rootFocus.focus(),
    onSent: () => shell.sounds?.cue("send"),
    onOpen: (args) => shell.openSession(args),
    onHistory: () => shell.showHistory(),
    onCard: (card) => measured(shell, { card }),
    inbox: shell.inbox,
    suggestion: suggestionOf(shell, active),
    onSuggestionUsed: () => spendSuggestion(shell, shell.active()),
    terminal: terminal === null ? null : terminalComposer(shell, terminal),
  };
}

function guestModel(terminal, meta) {
  return terminal?.harness ? { ...meta, model: meta.modelName } : meta;
}

/** @param {PokeCode} shell */
export function suggestionOf(shell, { terminal, chat }) {
  if (terminal !== null) return shell.suggestions.of(terminal.address);
  return chatOf(shell.link.state, chat).suggestion;
}

/** @param {PokeCode} shell */
function spendSuggestion(shell, { terminal, chat }) {
  if (terminal !== null) shell.suggestions.spend(terminal.address);
  if (terminal === null) clearSuggestion(shell.link.state, chat);
  touch(shell);
}

/** @param {PokeCode} shell */
export function dropLeftSuggestion(shell, { terminal, chat }) {
  const held = shell.suggestionHolder;
  const next = { terminal: terminal?.address ?? null, chat: terminal?.chat ?? chat };
  shell.suggestionHolder = next;
  if (held === null || held.chat === next.chat) return;
  if (held.terminal !== null) shell.suggestions.spend(held.terminal);
  if (held.terminal === null && held.chat !== null) clearSuggestion(shell.link.state, held.chat);
}

/** @param {PokeCode} shell */
export function terminalComposer(shell, terminal) {
  const { address } = terminal;
  if (!shell.hcReady && !shell.probing && shell.probedFor !== address) probeHc(shell, address);
  if (!shell.deliverers.has(address)) {
    const prompts = () => promptsOf(shell.promptItems(address));
    shell.deliverers.set(
      address,
      createDeliver({
        route: shell.route,
        address,
        link: shell.link,
        prompts,
        pending: pendingFor(shell, address),
        holder: holderFor(shell, address),
        guard: shell.pathGuard,
        fresh: () => isFreshTerminal(shell, address),
        screenReason: () => shell.screenReason(address),
        sent: (text) => shell.flip.commandSent(address, text),
      })
    );
  }
  probeEffort(shell, terminal.cwd);
  return {
    address,
    session: terminal.sessionId ?? null,
    ...harnessField(terminal.harness),
    reason: shell.composerReason(address),
    effort: Boolean(terminal.harness) || shell.effortCommand !== false,
    deliver: shell.deliverers.get(address),
  };
}

/** @param {PokeCode} shell */
export function promptItems(shell, address) {
  const { terminal } = shell.active();
  if (terminal?.address !== address || terminal.ref === null) return [];
  return chatOf(shell.link.state, terminal.ref.key).items;
}

/** @param {PokeCode} shell */
export function followedLive(shell, address) {
  const { terminal } = shell.active();
  if (terminal?.address !== address || terminal.ref === null) return false;
  const info = shell.link.tails.info(terminal.ref.key);
  return info.live === true && info.read === true;
}

/** @param {PokeCode} shell */
function pendingFor(shell, address) {
  const set = (list) => {
    shell.pending.set(address, list);
    touch(shell);
  };
  return {
    add: (args) => {
      shell.counter += 1;
      const entry = pendingEntry(args, shell.counter, Date.now());
      set(addPending(shell.pending.get(address) ?? [], entry));
      return entry;
    },
    drop: (entry) => set(removePending(shell.pending.get(address) ?? [], entry.id)),
    retext: (entry, text) => set(retextPending(shell.pending.get(address) ?? [], entry.id, text)),
    unsent: (entry) => set(unsentPending(shell.pending.get(address) ?? [], entry.id)),
    unchecked: (entry) => set(uncheckedPending(shell.pending.get(address) ?? [], entry.id)),
  };
}

/** @param {PokeCode} shell */
export function prunePending(shell, terminal) {
  const list = shell.pending.get(terminal.address) ?? [];
  if (list.length === 0 || terminal.ref === null) return;
  const rest = settle(list, chatOf(shell.link.state, terminal.ref.key).items, Date.now());
  if (rest.length === list.length && rest.every((entry, at) => entry === list[at])) return;
  shell.pending.set(terminal.address, rest);
  touch(shell);
}

export function historyScope({ terminal, meta }) {
  return {
    cwd: terminal?.cwd ?? meta?.cwd ?? defaultCwd(),
    project: terminal?.project ?? null,
    session: terminal?.sessionId ?? meta?.session ?? null,
  };
}

export function defaultCwd() {
  return spaceFolder(activeSpace(), panes()) || home();
}

/** @param {PokeCode} shell */
export function attachItems(shell, items, { focus = false } = {}) {
  if (!shell.ready || items.length === 0) return false;
  if (!shell.ui.open || shell.page !== "chat") shell.showPage("chat");
  setShared(ATTACH_KEY, nextAttach(shared(ATTACH_KEY), items, Date.now()));
  shell.cx.notify(shell.composer);
  if (focus) shell.sendInbox("focus");
  return true;
}
