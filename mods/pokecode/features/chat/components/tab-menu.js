import { div, image, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { footerHints, headerBand, inFont, paintOf } from "../../../shared/ui/bands.js";
import { ASSETS } from "../../../shared/assets/assets.js";
import { harnessOf, harnessOfArgv, mascotIdOf } from "../../../shared/lib/harness/harness.js";
import { mascotFile } from "../../../shared/lib/harness/mascot-art.js";
import { terminalTab } from "../utils/tabs.js";
import {
  POPUP_ROWS,
  popupNav,
  popupWheel,
  windowOf,
} from "../../composer/components/popups/popups.js";
import { hintsFor } from "../../../shared/utils/hints.js";
import { divider, menuLabel, menuRow, moveCursor } from "../../../shared/ui/menu.js";
import { stylePanel } from "../../../shared/ui/style-kit.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";

export const MENU_WIDTH = 232;
export const MENU_TITLE = "New tab";
export const MENU_LABELS = Object.freeze({ claudeCode: "Claude Code", terminal: "Terminal" });

const CLAUDE_KEY = "claude";
const ANTIGRAVITY = harnessOf("antigravity");
const FOCUS_DELAY_MS = 50;
const FOCUS_TRIES = 4;
const MENU_EDGE = 12;
const REPRESS_MS = 250;
const GUARD_MS = 250;
const ICON_SIZE = 16;
const LIST_PAD = 4;
const CLAUDE_ICON = Object.freeze({ type: "image", path: ASSETS.krabbyIcon });
const SHELL_ICON = Object.freeze({ type: "image", path: ASSETS.terminalIcon });
const AGENT_FALLBACK_ICON = Object.freeze({ type: "svg", path: "icons/shell.svg", tint: true });

const CHORDS = { enter: "pick", escape: "close" };
const STEP_CHORDS = { up: "up", down: "down", "ctrl-p": "up", "ctrl-n": "down" };

function agentIcon(agent) {
  if (typeof agent.icon !== "string") return AGENT_FALLBACK_ICON;
  return {
    type: agent.icon.endsWith(".svg") ? "svg" : "image",
    path: agent.icon,
    tint: agent.tint === true,
  };
}

function chatScope({ cwd, space }) {
  return { cwd, space };
}

function agentRow(agent, scope) {
  const args = terminalTab({
    name: agent.name,
    argv: agent.run,
    cwd: scope.cwd,
    space: scope.space,
  });
  return {
    key: `agent-${agent.key}`,
    group: "agents",
    label: agent.name,
    icon: agentIcon(agent),
    keys: "",
    action: { type: "tab", args },
  };
}

function isAntigravity(agent) {
  return ANTIGRAVITY.programKeys.includes(agent.key) || harnessOfArgv(agent.run) === ANTIGRAVITY;
}

function antigravityRow(scope) {
  const id = mascotIdOf(ANTIGRAVITY);
  const args = terminalTab({
    name: ANTIGRAVITY.name,
    argv: [...ANTIGRAVITY.run],
    cwd: scope.cwd,
    space: scope.space,
  });
  return {
    key: ANTIGRAVITY.id,
    group: "new",
    label: ANTIGRAVITY.name,
    icon: { type: "image", path: mascotFile(id, `${id}-icon.png`) },
    keys: "",
    action: { type: "tab", args },
  };
}

export function tabMenuRows({ agents = [], scope = {} } = {}) {
  const claudeInstalled = agents.find((agent) => agent.key === CLAUDE_KEY)?.installed !== false;
  const code = {
    key: "claude-code",
    group: "new",
    label: MENU_LABELS.claudeCode,
    icon: CLAUDE_ICON,
    keys: "",
    action: { type: "chat", args: chatScope(scope) },
  };
  const shell = {
    key: "terminal",
    group: "new",
    label: MENU_LABELS.terminal,
    icon: SHELL_ICON,
    keys: "",
    action: { type: "tab", args: terminalTab(scope) },
  };
  const installed = agents.filter((agent) => agent.key !== CLAUDE_KEY && agent.installed === true);
  const others = installed.filter((agent) => !isAntigravity(agent) && Array.isArray(agent.run));
  return [
    ...(claudeInstalled ? [code] : []),
    ...(installed.some(isAntigravity) ? [antigravityRow(scope)] : []),
    shell,
    ...others.map((agent) => agentRow(agent, scope)),
  ];
}

export function menuLeft(buttonLeft, areaWidth) {
  return Math.max(0, Math.min(buttonLeft, areaWidth - MENU_WIDTH - MENU_EDGE));
}

export function tabMenuKey(nav, event, count) {
  const chord = event.keystroke ?? event.key;
  const action = CHORDS[chord];
  if (action === "close") return { nav, action, handled: true };
  if (action === "pick" && count > 0) return { nav, action, handled: true };
  const step = STEP_CHORDS[chord];
  if (step === undefined || count === 0) return { nav, action: null, handled: false };
  const index = moveCursor(nav.index, step, count);
  return {
    nav: { ...nav, index, start: windowOf(index, count, nav.start) },
    action: null,
    handled: true,
  };
}

function iconView(icon, paint) {
  const slot = div()
    .flex_none()
    .w(SIZES.startMenu.icon)
    .h(SIZES.startMenu.icon)
    .flex()
    .items_center()
    .justify_center();
  if (icon.type === "image")
    return slot.child(image(icon.path).flex_none().w(ICON_SIZE).h(ICON_SIZE));
  return slot.child(
    svg(icon.path)
      .flex_none()
      .w(ICON_SIZE)
      .h(ICON_SIZE)
      .when(icon.tint, (el) => el.text_color(paint.t.t1))
  );
}

function keysView(keys, paint) {
  return inFont(div(), paint.fonts.mono)
    .flex_none()
    .text_size(TYPE.mono.chip)
    .text_color(paint.t.t3)
    .whitespace_nowrap()
    .child(keys);
}

function rowView(row, at, state, handlers, paint) {
  const spec = {
    id: `tab-menu-${row.key}`,
    selected: at === state.nav.index,
    look: state.look,
    onHover: (_event, cx) => handlers.move(at, cx),
    onClick: (_event, cx) => handlers.pick(row, cx),
  };
  return menuRow(spec, paint)
    .child(iconView(row.icon, paint))
    .child(menuLabel(row.label, paint))
    .when(row.keys !== "", (el) => el.child(keysView(row.keys, paint)));
}

function listOf(state, handlers, paint) {
  const start = windowOf(state.nav.index, state.rows.length, state.nav.start);
  const out = [];
  state.rows.slice(start, start + POPUP_ROWS).forEach((row, offset) => {
    const at = start + offset;
    if (offset > 0 && state.rows[at - 1].group !== row.group) out.push(divider(paint));
    out.push(rowView(row, at, state, handlers, paint));
  });
  return v_flex().flex_none().px(LIST_PAD).py(LIST_PAD).children(out);
}

export function renderTabMenu(state, handlers) {
  const paint = paintOf(state.look);
  if (!paint) return div();
  const round = SIZES.radius.card - 1;
  return stylePanel(v_flex().id("tab-menu"), paint, {
    token: "glassPill",
    radius: SIZES.radius.card,
    width: MENU_WIDTH,
  })
    .flex_none()
    .w_full()
    .when(Boolean(state.focus), (el) => el.track_focus(state.focus))
    .on_mouse_down_out((_event, cx) => (handlers.away ?? handlers.close)(cx))
    .on_scroll_wheel((event, cx) => {
      const next = popupWheel(state.nav, event, state.rows.length);
      if (next !== state.nav) handlers.change(next, cx);
    })
    .on_key_down((event, cx) => {
      const next = tabMenuKey(state.nav, event, state.rows.length);
      if (!next.handled) return;
      cx.stop_propagation();
      if (next.action === "pick") handlers.pick(state.rows[state.nav.index], cx);
      if (next.action === "close") handlers.close(cx);
      if (next.nav !== state.nav) handlers.change(next.nav, cx);
    })
    .child(headerBand({ title: MENU_TITLE, look: state.look, round }))
    .child(listOf(state, handlers, paint))
    .child(footerHints(hintsFor("popup"), state.look, round));
}

/** @param {{ onDismiss?: (...args: any[]) => any, [key: string]: any }} options */
export function createTabMenu({ cx, focus, agents, onPick, onDismiss = () => {}, now = Date.now }) {
  let shown = null;
  let runs = 0;
  let closedAt = -Infinity;
  let openedAt = -Infinity;

  function guarded() {
    return now() - openedAt < GUARD_MS;
  }

  function load(scope, run) {
    cx.spawn(async (task) => {
      const found = await agents.load(scope.machine).catch(() => null);
      if (found !== null && run === runs && shown !== null) shown.agents = found;
      task.notify();
    });
  }

  function open(scope) {
    runs += 1;
    openedAt = now();
    shown = { scope, agents: agents.cached(scope.machine), nav: popupNav() };
    load(scope, runs);
    claimFocus(runs, FOCUS_TRIES);
    cx.notify();
  }

  function claimFocus(run, left) {
    cx.timer.after(FOCUS_DELAY_MS, () => {
      if (shown === null || run !== runs) return;
      if (!focus.is_focused()) focus.focus();
      if (left > 1) claimFocus(run, left - 1);
    });
  }

  function close() {
    if (shown === null) return;
    shown = null;
    closedAt = now();
    cx.notify();
  }

  function dismiss() {
    if (shown === null) return;
    close();
    onDismiss();
  }

  function toggle(scope) {
    if (shown !== null) {
      if (!guarded()) dismiss();
      return;
    }
    if (now() - closedAt < REPRESS_MS) return;
    open(scope);
  }

  function pick(row) {
    if (shown === null || !row || guarded()) return;
    close();
    onPick(row.action);
  }

  function view(look) {
    if (shown === null) return null;
    const state = shown;
    const rows = tabMenuRows({ agents: state.agents, scope: state.scope });
    const nav = { ...state.nav, index: Math.min(state.nav.index, rows.length - 1) };
    const handlers = {
      pick: (row) => pick(row),
      move: (index) => {
        if (index === state.nav.index) return;
        state.nav = { ...state.nav, index };
        cx.notify();
      },
      change: (next) => {
        state.nav = next;
        cx.notify();
      },
      close: dismiss,
      away: () => {
        if (!guarded()) dismiss();
      },
    };
    return renderTabMenu({ rows, nav, look, focus }, handlers);
  }

  return { open, close, toggle, view, isOpen: () => shown !== null };
}
