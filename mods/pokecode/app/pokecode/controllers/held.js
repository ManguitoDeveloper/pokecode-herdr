/** @import { PokeCode } from "../pokecode.js" */
import { panes, window } from "herdr";
import { STATES } from "../../../features/terminal/utils/screen-state.js";
import { heldAsks } from "../../../shared/store/held-cards.js";
import { placeOf } from "../../../shared/utils/waiting.js";
import { noop } from "../utils/noop.js";

const PROMPT_GONE_MS = 2000;
const SHOWN_MAX = 64;
const WITHDRAWN = Infinity;
const HANDED_BACK = new Set(["closed", "away", "shown", "timeout", "stopping", "lost"]);
const ASKING = new Set([STATES.ask, STATES.dialog]);
const askedThere = new WeakSet();

export const NO_HELD = Object.freeze({ tabs: new Map(), waiting: [], unmatched: [] });

function placesOf(sticky, spaces) {
  const open = new Set(spaces.flatMap((space) => space.tabs.map((tab) => tab.id)));
  return [...sticky]
    .filter(([tab]) => open.has(tab))
    .map(([tab, { identity }]) => ({ tab, session: identity.session, pane: identity.address }));
}

export function placeHeld(state, sticky, spaces) {
  const live = heldAsks(state);
  const ended = [...(state.ended ?? [])].map(([chat, record]) => ({ chat, ask: record }));
  if (live.length === 0 && ended.length === 0) return NO_HELD;
  const places = placesOf(sticky, spaces);
  const tabs = new Map();
  for (const { chat, ask } of [...ended, ...live]) {
    const tab = placeOf(ask, places);
    if (tab !== null) tabs.set(chat, tab);
  }
  const waiting = new Set(live.map(({ chat }) => tabs.get(chat)).filter(Boolean));
  const unmatched = live.filter(({ chat }) => !tabs.has(chat)).map(({ ask }) => ask.session);
  return { tabs, waiting: [...waiting], unmatched: [...new Set(unmatched)] };
}

const screenOf = (shell, view) => shell.screenStates.get(view.terminal?.address)?.state;

function quiet(shell, next, key, act) {
  const now = Date.now();
  const since = shell.heldQuiet.get(key) ?? now;
  const due = now - since >= PROMPT_GONE_MS;
  if (due) act();
  next.set(key, due ? WITHDRAWN : since);
}

/** @param {PokeCode} shell */
function withdrawGone(shell, view, next) {
  if (screenOf(shell, view) !== STATES.input) return;
  for (const { chat, ask } of heldAsks(shell.link.state)) {
    if (ask.kind !== "permission" || shell.held.tabs.get(chat) !== view.tab) continue;
    quiet(shell, next, ask.id, () =>
      shell.link.request("withdraw", { session: ask.session }).catch(noop)
    );
  }
}

/** @param {PokeCode} shell */
function dropAnswered(shell, view, next) {
  const screen = screenOf(shell, view);
  for (const [chat, record] of shell.link.state.ended ?? []) {
    if (!HANDED_BACK.has(record.why) || shell.held.tabs.get(chat) !== view.tab) continue;
    if (ASKING.has(screen)) askedThere.add(record);
    const answered = screen === STATES.working && askedThere.has(record);
    if (screen !== STATES.input && !answered) continue;
    quiet(shell, next, `ended:${record.id}`, () => shell.link.dismissHeld(chat));
  }
}

function shownPlaces(shell) {
  const tab = shell.visit?.tab;
  if (!tab) return [];
  const identity = shell.sticky.get(tab)?.identity;
  const beside = panes()
    .filter((pane) => pane.tab === tab)
    .map((pane) => pane.terminal);
  return [...new Set([identity?.session, identity?.address, ...beside].filter(Boolean))];
}

/** @param {PokeCode} shell */
export function syncHeld(shell, view) {
  shell.link?.declare?.({
    open: shell.ui.open,
    front: window().active === true,
    terminals: [...shownPlaces(shell), ...shell.held.unmatched].slice(0, SHOWN_MAX),
  });
  if (!shell.link?.state) return;
  const next = new Map();
  withdrawGone(shell, view, next);
  dropAnswered(shell, view, next);
  shell.heldQuiet = next;
}

/** @param {PokeCode} shell */
export function heldKey(shell) {
  const state = shell.link?.state;
  return [
    [...shell.held.tabs],
    heldAsks(state).map(({ ask }) => ask.id),
    [...(state?.ended ?? [])].map(([chat, record]) => [chat, record.id, record.why]),
  ];
}
