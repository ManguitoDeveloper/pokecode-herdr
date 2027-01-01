import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import {
  agents,
  checking,
  machines,
  openOverlay,
  panes,
  run,
  setAgentOrder,
  shared,
  spaces,
  terminals,
  window,
} from "herdr";
import { exec, hc, watchFolder } from "../../shared/lib/io/commands.js";
import { createClock } from "../../shared/lib/clock/clock.js";
import { createViewTimers } from "../../shared/lib/clock/timers.js";
import { uiPath } from "../../shared/assets/assets.js";
import {
  SIDEBAR_TOP,
  blurLayers,
  fillLayer,
  makeRect,
  SIDEBAR_SLIDE,
  ownsWheel,
  shield,
} from "../../shared/ui/glass.js";
import { gameLayers, insetsOf, isGame } from "../../shared/ui/style-kit.js";
import { BAND_HINTS, hintsFor } from "../../shared/utils/hints.js";
import { footerHints, headerBand, inFont, paintOf } from "../../shared/ui/bands.js";
import { timed } from "../../shared/lib/io/stats.js";
import { MOTION, SIZES, TYPE, glassFill } from "../../shared/theme/tokens.js";
import { createRepoWatch, readGit } from "../../shared/lib/git/git.js";
import { spinning } from "../../shared/ui/pulse.js";
import { markAgents, markSpace } from "../../shared/utils/waiting.js";
import {
  IDLE_DRAG,
  buildSpaces,
  chunked,
  hoverDrag,
  localCommons,
  placeKeys,
  placesToCheck,
  pressDrag,
  releaseDrag,
  rowIndexOf,
} from "./components/spaces/spaces.model.js";
import { renderNewSpace, spaceRows } from "./components/spaces/spaces.js";
import {
  FOLDED_KEY,
  RECONNECTING_KEY,
  buildMachines,
  hasRemote,
  parseFolded,
  parseMachines,
  parseReconnecting,
  reconnectMachine,
  serializeFolded,
  toggleFolded,
} from "./components/machines/machines.model.js";
import { renderMachines } from "./components/machines/machines.js";
import {
  actionSteps,
  agentKey,
  buildAgentsModel,
  cursorRow,
  rowActions,
  tabIndex,
  trackChanges,
  visibleRows,
} from "./components/agents/agents.model.js";
import { renderAgents } from "./components/agents/agents.js";
import { pointerAgentMenu } from "./components/agents/agents.view.js";
import { runStep } from "./utils/agent-steps.js";
import { createMarks } from "./controllers/marks.js";
import { createArrivals, nestWorktrees } from "./controllers/nest.model.js";

export const SIDEBAR_STATES = ["open", "rail", "hidden"];

export const CHANGED_KEY = "pokecode.agents.changed";

const ICON_DIR = "mods/workspace-chrome";
const DEFAULT_RECT = Object.freeze({
  left: SIZES.margin,
  top: SIDEBAR_TOP,
  width: SIZES.sidebar.width,
  height: 0,
});
const LINK_POLL_MS = 1000;
const MACHINES_TICK_MS = 15_000;
const CLOCK_TICK_MS = 30_000;
const IDLE_MACHINES_MS = 60_000;
const IDLE_TICK_MS = 1000;
const TICK_MS = 250;
const GIT_MAX_AGE_MS = 60_000;
const GIT_AT_ONCE = 6;
const RESTART_ARMED_MS = 10000;
const SPACES_SHARE = 0.38;
const SPACES_MIN = SIZES.sidebar.spaceRow * 3;
const PAD_X = 8;
const PAD_Y = 4;
const ROW_STACK = 2;
const BUTTON = 24;
const BUTTON_ICON = 14;
const HEADER_GAP = 8;
const FOOTER_PAD_X = 12;
const FOOTER_GAP = 9;
const FOOTER_TEXT = 13;
const FOOTER_ICON = 14;
const RAIL_CELL = { width: 40, height: 36 };
const POPUP = { width: 200, height: 260 };
const MACHINE_DIALOG = 560;

export function widthOf(state, peek, rect) {
  if (state === "hidden") return 0;
  if (state === "rail" && peek) return Math.max(rect.width, SIZES.sidebar.width);
  return rect.width;
}

export function spacesMax(rect) {
  return Math.max(SPACES_MIN, Math.floor(rect.height * SPACES_SHARE));
}

export function linkLabel(link) {
  if (!link) return "link: off";
  return `link: ${link.transport() ?? link.status()}`;
}

const DOWN_LABELS = new Set(["link: down", "link: off"]);

export function footerModel(agentList, link, restarting = false, armed = false) {
  const local = agentList.filter(
    (agent) => !String(agent.address ?? agent.terminal ?? "").includes("/")
  ).length;
  const noun = local === 1 ? "agent" : "agents";
  return [
    {
      key: "computer",
      icon: "monitor",
      label: "This computer",
      meta: `${local} ${noun}`,
      action: null,
    },
    { key: "add-machine", icon: "plus", label: "Add machine", meta: null, action: "add-machine" },
    {
      key: "restart",
      icon: restarting ? "spinner" : "restart",
      busy: restarting,
      alert: DOWN_LABELS.has(linkLabel(link)),
      label: armed ? "Press again to restart" : "Restart chat engine",
      meta: armed ? null : linkLabel(link),
      action: restarting ? null : "restart",
    },
  ];
}

export function sidebarContext(input) {
  return {
    look: input.look,
    paint: input.paint,
    compact: input.compact,
    width: input.width,
    link: input.link,
    chats: input.chats,
    spaces: input.spaces,
    panes: input.panes,
    agents: input.agents,
    machines: input.machines,
    machineList: input.machineList,
    activeSpace: input.spaces.find((space) => space.active)?.id ?? null,
  };
}

export function parseRecord(text) {
  try {
    const parsed = JSON.parse(text ?? "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {
    return {};
  }
  return {};
}

const stored = (key) => globalThis.localStorage?.getItem(key) ?? null;
const store = (key, text) => globalThis.localStorage?.setItem(key, text);

function iconButton(id, icon, label, paint, onClick) {
  return div()
    .id(id)
    .flex()
    .flex_none()
    .size(BUTTON)
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.control)
    .cursor_pointer()
    .text_color(paint.t.t2)
    .hover((state) => state.bg(paint.t.hover))
    .tooltip(label)
    .on_mouse_down("left", shield)
    .on_click(onClick)
    .child(svg(`${ICON_DIR}/${icon}.svg`).size(BUTTON_ICON));
}

function placedDrawer(rect, width, extras, paint) {
  const { transition, onHover } = extras;
  return ownsWheel(div().id("sidebar").absolute().left(rect.left).top(rect.top).w(width))
    .on_mouse_down("left", shield)
    .when(rect.height > 0, (el) => el.h(rect.height))
    .when(rect.height <= 0, (el) => el.bottom(SIZES.margin))
    .when(!paint.reduceMotion, (el) => el.transition("width", transition ?? SIDEBAR_SLIDE))
    .on_hover(onHover);
}

function gameDrawer(paint, rect, width, extras) {
  const layers = gameLayers({
    frame: paint.frame,
    color: glassFill(paint.t.glassSidebar, "game"),
    width,
    height: rect.height,
  });
  return placedDrawer(rect, width, extras, paint)
    .overflow_hidden()
    .child(layers.fill)
    .children(layers.frame);
}

function drawer(paint, rect, width, extras) {
  if (isGame(paint.style)) return gameDrawer(paint, rect, width, extras);
  const { blur } = extras;
  const edge = SIZES.radius.drawer;
  return placedDrawer(rect, width, extras, paint)
    .rounded(edge)
    .overflow_hidden()
    .border(1)
    .border_color(paint.t.keyline)
    .shadow_lg()
    .when(paint.style === "glass" && Boolean(blur?.file) && rect.height > 0, (el) =>
      el.children(blurLayers({ file: blur.file, place: blur, height: rect.height, radius: edge }))
    )
    .child(fillLayer(glassFill(paint.t.glassSidebar, paint.style), edge))
    .when(paint.style === "glass", (el) =>
      el
        .child(div().absolute().top(0).left(edge).right(edge).h(1).bg(paint.t.highlight))
        .child(div().absolute().left(0).top(edge).bottom(edge).w(1).bg(paint.t.highlightSide))
    );
}

function footerIcon(entry, paint) {
  const own = entry.icon === "restart";
  const file = own ? uiPath("glyphs", `${entry.icon}.svg`) : `${ICON_DIR}/${entry.icon}.svg`;
  return svg(file)
    .flex_none()
    .size(FOOTER_ICON)
    .when(entry.busy === true, (el) =>
      spinning(el, MOTION.spinMs, { reduced: paint.reduceMotion })
    );
}

function restartNote(text, paint) {
  return inFont(div(), paint.fonts.body)
    .id("sidebar-restart-warning")
    .px(FOOTER_PAD_X)
    .py(PAD_Y)
    .text_size(TYPE.body.meta)
    .text_color(paint.t.red)
    .child(text);
}

function footerRow(entry, paint, handlers) {
  return h_flex()
    .id(`sidebar-${entry.key}`)
    .flex_none()
    .h(SIZES.sidebar.footerRow)
    .px(FOOTER_PAD_X)
    .gap(FOOTER_GAP)
    .items_center()
    .rounded(SIZES.radius.control)
    .text_color(paint.t.t2)
    .when(entry.action !== null, (el) =>
      el
        .cursor_pointer()
        .hover((state) => state.bg(paint.t.hover))
        .on_click((_event, cx) => handlers.footer(entry.action, cx))
    )
    .child(footerIcon(entry, paint))
    .child(
      inFont(div(), paint.fonts.body)
        .flex_1()
        .min_w_0()
        .truncate()
        .text_size(FOOTER_TEXT)
        .when(entry.alert === true, (el) => el.text_color(paint.t.red))
        .child(entry.label)
    )
    .when(entry.meta !== null, (el) =>
      el.child(
        inFont(div(), paint.fonts.body)
          .flex_none()
          .text_size(TYPE.body.meta)
          .text_color(paint.t.t3)
          .child(entry.meta)
      )
    );
}

export class Sidebar extends View {
  init(props, cx) {
    this.props = props ?? {};
    this.marks = createMarks(cx, createClock({ visible: () => window()?.visible }));
    this.drag = IDLE_DRAG;
    this.peek = false;
    this.rows = [];
    this.baseRows = [];
    this.git = {};
    this.checked = {};
    this.dirty = new Set();
    this.refreshing = false;
    this.machineList = [];
    this.copied = null;
    this.folded = parseFolded(stored(FOLDED_KEY));
    this.reconnecting = parseReconnecting(stored(RECONNECTING_KEY));
    this.changed = parseRecord(stored(CHANGED_KEY));
    this.agentFolds = new Set();
    this.menu = null;
    this.cursor = null;
    this.agentKeys = [];
    this.agentRows = new Map();
    this.agentTotal = [];
    this.restarting = false;
    this.armed = 0;
    this.arms = 0;
    this.agentSelected = null;
    this.agentFocus = cx.focus_handle();
    this.menuFocus = cx.focus_handle();
    this.orderKey = null;
    this.scroll = ScrollHandle.new();
    this.revealed = null;
    this.revealedAt = -1;
    this.arrivals = createArrivals(spaces().map((space) => space.id));
    this.watch = createRepoWatch({ watchFolder, onChange: (common) => this.dirty.add(common) });
    this.timers = createViewTimers(cx, window);
    this.handlers = this.makeHandlers();
    this.machineHandlers = this.makeMachineHandlers();
    this.agentHandlers = this.makeAgentHandlers();
    if (checking()) return;
    this.watchLink(cx);
    this.refreshMachines(cx);
    this.startTimers();
  }

  startTimers() {
    const tick = (task) => this.tick(task);
    const machines = (task) => this.refreshMachines(task);
    const age = (task) => task.notify();
    this.timers.onBeat(() => this.marks.retry());
    this.timers.every(
      {
        name: "sidebar.tick",
        ms: IDLE_TICK_MS,
        hidden: "pause",
        unfocusedMs: IDLE_TICK_MS,
        quickMs: TICK_MS,
        quick: () => this.arrivals.waiting(this.baseRows),
        refresh: tick,
      },
      tick
    );
    this.timers.every(
      {
        name: "sidebar.machines",
        ms: IDLE_MACHINES_MS,
        hidden: "pause",
        unfocusedMs: IDLE_MACHINES_MS,
        quickMs: MACHINES_TICK_MS,
        quick: () => this.machineList.some((machine) => !this.folded.has(machine.name)),
        refresh: machines,
      },
      machines
    );
    this.timers.every(
      { name: "sidebar.clock", ms: CLOCK_TICK_MS, hidden: "pause", refresh: age },
      age
    );
  }

  update(props) {
    this.props = props ?? {};
  }

  makeHandlers() {
    return {
      press: (row, cx) => {
        this.drag = pressDrag(row.id);
        cx.notify();
      },
      hover: (row, cx) => {
        const next = hoverDrag(this.drag, this.rows, row.id);
        if (next === this.drag) return;
        this.drag = next;
        cx.notify();
      },
      release: (row, cx) => {
        const { state, action } = releaseDrag(this.drag, this.rows, row.id);
        this.drag = state;
        if (action?.type === "select") run("space.select", { id: action.id });
        if (action?.type === "move") run("space.move", { id: action.id, index: action.index });
        cx.notify();
      },
      cancel: (cx) => {
        if (this.drag.pressed === null) return;
        this.drag = IDLE_DRAG;
        cx.notify();
      },
      menu: (row) =>
        openOverlay({
          mod: "menu",
          kind: "popup",
          ...POPUP,
          props: { tab: "space", target: { id: row.id } },
        }),
      newSpace: (machine) => run("space.new", { machine: machine ?? "" }),
      footer: (action, cx) => {
        if (action === "add-machine") {
          this.props.onWindow?.();
          run("mod.open", { name: "machine-add" });
        }
        if (action === "restart") this.restartEngine(cx);
      },
    };
  }

  makeMachineHandlers() {
    return {
      toggle: (group, cx) => {
        this.folded = toggleFolded(this.folded, group.name);
        store(FOLDED_KEY, serializeFolded(this.folded));
        if (!this.folded.has(group.name)) this.refreshMachines(cx);
        cx.notify();
      },
      addSpace: (group) => run("space.new", { machine: group.name ?? "" }),
      copyLogin: (group, cx) => {
        cx.write_to_clipboard(group.login.command);
        this.copied = group.login.command;
        cx.notify();
      },
      reconnect: (group, cx) => this.reconnect(group, cx),
      openLinger: () => {
        this.props.onWindow?.();
        openOverlay({ mod: "machine-add", kind: "dialog", width: MACHINE_DIALOG });
      },
      openSettings: () => run("app.settings", { section: "machines" }),
      refresh: (_group, cx) => this.refreshMachines(cx),
    };
  }

  makeAgentHandlers() {
    return {
      mark: (row) => this.marks.entity(row.key),
      onOpen: (row, cx) => this.act("open", row, cx),
      onMenu: (row, cx, at) => {
        this.menu = row ? { key: row.key, index: 0, at } : null;
        if (row) this.menuFocus.focus();
        cx.notify();
      },
      onKey: (event, cx) => this.onAgentKey(event, cx),
      onAction: (action, row, cx) => {
        this.menu = null;
        this.act(action, row, cx);
        cx.notify();
      },
      onFold: (key, cx) => {
        if (this.agentFolds.has(key)) this.agentFolds.delete(key);
        else this.agentFolds.add(key);
        cx.notify();
      },
    };
  }

  onAgentKey(event, cx) {
    const menuRow = this.menu === null ? null : (this.agentRows.get(this.menu.key) ?? null);
    const menu =
      menuRow === null ? null : { index: this.menu.index, count: rowActions(menuRow).length };
    const cursor = cursorRow(this.agentKeys, this.cursor, this.agentSelected);
    const step = agentKey({ keys: this.agentKeys, cursor, menu }, event);
    if (step === null) return;
    cx.stop_propagation();
    this.cursor = step.cursor;
    if (menu !== null) this.menu = { ...this.menu, index: step.menuIndex };
    this.runAgentStep(step, menuRow, cx);
    cx.notify();
  }

  runAgentStep(step, menuRow, cx) {
    const row = this.agentRows.get(step.cursor) ?? null;
    if (step.action === "open" && row !== null) this.act("open", row, cx);
    if (step.action === "menu" && row !== null) this.openAgentMenu(row);
    if (step.action === "close") this.closeAgentMenu();
    if (step.action === "leave") this.props.onLeave?.();
    if (step.action !== "run") return;
    const item = rowActions(menuRow)[this.menu.index];
    this.closeAgentMenu();
    if (item) this.act(item.id, menuRow, cx);
  }

  openAgentMenu(row) {
    this.menu = { key: row.key, index: 0, at: undefined };
    this.menuFocus.focus();
  }

  closeAgentMenu() {
    const pointer = this.menu?.at !== undefined;
    this.menu = null;
    if (!pointer) this.agentFocus.focus();
  }

  act(action, row) {
    const context = {
      transcripts: this.props.transcripts ?? {},
      activeSpace: spaces().find((space) => space.active)?.id,
    };
    for (const step of actionSteps(action, row, context)) this.runStep(step);
  }

  runStep(step) {
    runStep(step, { run, props: this.props });
  }

  watchLink(cx) {
    cx.spawn(async (task) => {
      let linked = null;
      let seen;
      for (;;) {
        const link = this.props.link ?? null;
        if (link !== linked) {
          linked = link;
          seen = undefined;
        }
        if (link === null) {
          await task.sleep(LINK_POLL_MS);
          continue;
        }
        const version = await link.next("status", seen);
        if (version === null) return;
        seen = version;
        task.notify();
      }
    });
  }

  restartEngine(cx) {
    const link = this.props.link;
    if (!link || this.restarting || link.restarting()) return;
    if (link.restartWarning() !== null && this.armed === 0) {
      this.arm(cx);
      return;
    }
    this.armed = 0;
    this.restarting = true;
    cx.notify();
    cx.spawn(async (task) => {
      await link.restartEngine().catch(() => null);
      this.restarting = false;
      task.notify();
    });
  }

  arm(cx) {
    this.arms += 1;
    const mine = this.arms;
    this.armed = mine;
    cx.notify();
    cx.spawn(async (task) => {
      await task.sleep(RESTART_ARMED_MS);
      if (this.armed !== mine) return;
      this.armed = 0;
      task.notify();
    });
  }

  refreshMachines(cx) {
    cx.spawn(async (task) => {
      const result = await hc(["machine", "ls", "--json"]).catch(() => null);
      if (result?.code !== 0) return;
      const next = parseMachines(result.stdout);
      if (JSON.stringify(next) === JSON.stringify(this.machineList)) return;
      this.machineList = next;
      task.notify();
    });
  }

  reconnect(group, cx) {
    const { name, machine } = group;
    if (this.reconnecting[name]?.busy) return;
    cx.spawn(async (task) => {
      const save = (state) => {
        this.reconnecting[name] = state;
        store(RECONNECTING_KEY, JSON.stringify(this.reconnecting));
        task.notify();
      };
      const failure = await reconnectMachine(machine, this.reconnecting[name], hc, save);
      if (failure) {
        this.reconnecting[name] = failure;
      } else {
        delete this.reconnecting[name];
        this.folded = new Set([...this.folded].filter((folded) => folded !== name));
        store(FOLDED_KEY, serializeFolded(this.folded));
      }
      store(RECONNECTING_KEY, JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      task.notify();
    });
  }

  tick(cx) {
    if (this.arrivals.waiting(this.baseRows)) cx.notify();
    this.refreshGit(cx);
  }

  refreshGit(cx) {
    if (this.refreshing) return;
    const list = spaces();
    const ps = panes();
    const keys = placeKeys(list, ps);
    for (const key of Object.keys(this.checked)) {
      if (keys.has(key)) continue;
      delete this.checked[key];
      delete this.git[key];
    }
    const state = {
      checked: this.checked,
      git: this.git,
      watched: new Set(this.watch.watched()),
      dirty: this.dirty,
      folded: this.folded,
      active: window().active,
      maxAge: GIT_MAX_AGE_MS,
    };
    const due = placesToCheck(list, ps, state, Date.now());
    this.dirty.clear();
    if (due.length === 0) return;
    this.refreshing = true;
    cx.spawn(async (task) => {
      for (const batch of chunked(due, GIT_AT_ONCE))
        await Promise.all(batch.map((place) => this.readPlace(place)));
      this.watch.sync(localCommons(this.git));
      this.refreshing = false;
      task.notify();
    });
  }

  async readPlace(place) {
    this.checked[place.key] = Date.now();
    const info = await readGit(exec, { cwd: place.cwd, on: place.machine }).catch(() => undefined);
    if (info !== undefined) this.git[place.key] = info;
  }

  context(paint, compact, width) {
    const link = this.props.link ?? null;
    return sidebarContext({
      look: this.props.look,
      paint,
      compact,
      width,
      link,
      chats: link?.summaries?.() ?? [],
      spaces: spaces().map((space) => markSpace(space, this.props.waiting ?? [])),
      panes: panes(),
      agents: markAgents(agents(), this.props.waiting),
      machines: machines(),
      machineList: this.machineList,
    });
  }

  machineGroups(ctx) {
    return buildMachines(ctx.machineList, {
      layouts: ctx.machines,
      spaces: ctx.spaces,
      shown: new Set(this.rows.map((row) => row.id)),
      reconnecting: this.reconnecting,
      folded: this.folded,
      copied: this.copied,
      collapsed: ctx.compact,
      look: ctx.look,
      fonts: ctx.paint.fonts,
      reduceMotion: ctx.paint.reduceMotion,
    });
  }

  spacesEntries(ctx) {
    const groups = this.machineGroups(ctx);
    const headed = hasRemote(groups);
    return groups.flatMap((group) => {
      const mine = this.rows.filter((row) => row.machine === group.name);
      const view = {
        look: ctx.look,
        compact: ctx.compact,
        rows: mine,
        all: this.rows,
        drag: this.drag,
        machine: group.name,
      };
      const head = headed ? [{ id: null, node: renderMachines(group, this.machineHandlers) }] : [];
      if (headed && group.body !== "spaces") return head;
      if (mine.length === 0)
        return [...head, { id: null, node: renderNewSpace(view, this.handlers) }];
      const nodes = spaceRows(view, this.handlers);
      return [...head, ...nodes.map((node, at) => ({ id: mine[at].id, node }))];
    });
  }

  reveal(entries, activeId) {
    const at = rowIndexOf(entries, activeId);
    if (activeId === this.revealed && at === this.revealedAt) return;
    this.revealed = activeId;
    this.revealedAt = at;
    if (at >= 0) this.scroll.scroll_to_item(at);
  }

  spacesList(ctx, rect) {
    this.rows = buildSpaces(ctx.spaces, {
      panes: ctx.panes,
      git: this.git,
      colors: shared("space.colors") ?? {},
      agents: ctx.agents,
      chats: ctx.chats,
      nest: (rows) => {
        this.baseRows = rows;
        return nestWorktrees(this.arrivals.admit(rows, Date.now()));
      },
    });
    this.timers.resume();
    const entries = this.spacesEntries(ctx);
    this.reveal(entries, ctx.activeSpace);
    return v_flex()
      .id("sidebar-spaces")
      .flex_none()
      .max_h(spacesMax(rect))
      .when(ctx.compact, (el) => el.overflow_y_scroll())
      .when(!ctx.compact, (el) => el.overflow_y_scrollbar())
      .track_scroll(this.scroll)
      .px(ctx.compact ? 0 : PAD_X)
      .py(PAD_Y)
      .gap(ROW_STACK)
      .when(ctx.compact, (el) => el.items_center())
      .on_mouse_up("left", (_event, cx) => this.handlers.cancel(cx))
      .children(entries.map((entry) => entry.node));
  }

  trackAgents(rows, now) {
    const next = trackChanges(this.changed, rows, now);
    if (!next.dirty) return;
    this.changed = next.changed;
    store(CHANGED_KEY, JSON.stringify(this.changed));
  }

  orderAgents(order) {
    const key = order.join(",");
    if (key === this.orderKey) return;
    this.orderKey = key;
    setAgentOrder(order);
  }

  agentsList(ctx) {
    const now = Date.now();
    const built = buildAgentsModel({
      agents: ctx.agents,
      chats: ctx.chats,
      terminals: terminals(),
      helpers: this.props.helpers ?? [],
      kinds: this.props.kinds ?? {},
      tabs: tabIndex(ctx.spaces),
      transcripts: this.props.transcripts ?? {},
      harnesses: this.props.harnesses,
      names: this.props.names ?? {},
      activeChat: this.props.activeChat ?? null,
      changed: this.changed,
      folded: this.agentFolds,
      now,
    });
    this.agentTotal = built.rows;
    this.trackAgents(built.rows, now);
    this.orderAgents(built.order);
    const shown = visibleRows(built.sections, this.agentFolds);
    this.agentKeys = shown.map((row) => row.key);
    this.agentRows = new Map(shown.map((row) => [row.key, row]));
    this.agentSelected = shown.find((row) => row.selected)?.key ?? null;
    this.marks.note(shown, ctx.paint.reduceMotion);
    const cursor = this.agentFocus.is_focused()
      ? cursorRow(this.agentKeys, this.cursor, this.agentSelected)
      : null;
    const list = renderAgents(
      {
        ...built,
        look: ctx.look,
        folded: this.agentFolds,
        menu: this.menu,
        menuFocus: this.menuFocus,
        rail: ctx.compact,
        cursor,
      },
      this.agentHandlers
    );
    if (ctx.compact) return list;
    return list
      .track_focus(this.agentFocus)
      .on_key_down((event, cx) => this.onAgentKey(event, cx))
      .on_mouse_down("left", () => this.agentFocus.focus());
  }

  header(ctx) {
    const { paint } = ctx;
    return h_flex()
      .flex_none()
      .h(SIZES.sidebar.header)
      .w_full()
      .pl(PAD_X + PAD_Y)
      .pr(PAD_X + PAD_Y)
      .gap(HEADER_GAP)
      .items_center()
      .child(
        inFont(div(), paint.fonts.pixel)
          .flex_1()
          .text_size(TYPE.pixel.band)
          .text_color(paint.t.t1)
          .child("HERDR")
      )
      .child(
        iconButton("sidebar-search", "search", "Search", paint, () =>
          run("mod.open", { name: "picker" })
        )
      )
      .child(
        iconButton("sidebar-collapse", "sidebar", "Collapse", paint, () => run("pokecode.sidebar"))
      );
  }

  footer(ctx) {
    const { paint } = ctx;
    const busy = this.restarting || ctx.link?.restarting?.() === true;
    const warning = this.armed === 0 ? null : (ctx.link?.restartWarning() ?? null);
    const entries = footerModel(this.agentTotal, ctx.link, busy, warning !== null);
    if (ctx.compact) {
      const add = entries.find((entry) => entry.action === "add-machine");
      return v_flex()
        .flex_none()
        .items_center()
        .py(PAD_Y)
        .child(
          iconButton(`sidebar-${add.key}`, add.icon, add.label, paint, () =>
            run("mod.open", { name: "machine-add" })
          )
        );
    }
    return v_flex()
      .flex_none()
      .px(PAD_X)
      .pt(PAD_Y)
      .pb(PAD_X)
      .when(warning !== null, (el) => el.child(restartNote(warning, paint)))
      .children(entries.map((entry) => footerRow(entry, paint, this.handlers)));
  }

  openBody(ctx, rect) {
    const { paint, look } = ctx;
    const add = iconButton("sidebar-space-new", "plus", "New space", paint, () => run("space.new"));
    return v_flex()
      .size_full()
      .child(this.header(ctx))
      .child(headerBand({ title: "Spaces", hints: BAND_HINTS.spaces, right: add, look }))
      .child(this.spacesList(ctx, rect))
      .child(headerBand({ title: "Agents", hints: BAND_HINTS.agents, look }))
      .child(this.agentsList(ctx))
      .child(footerHints(hintsFor("sidebar"), look))
      .child(this.footer(ctx));
  }

  railBody(ctx, rect) {
    return v_flex()
      .size_full()
      .items_center()
      .pt(PAD_Y)
      .pb(PAD_Y)
      .child(this.spacesList(ctx, rect))
      .child(div().flex_none().w(RAIL_CELL.width).h(1).bg(ctx.paint.t.hairline))
      .child(this.agentsList(ctx))
      .child(this.footer(ctx));
  }

  setPeek(peek, rect) {
    if (this.peek === peek) return;
    this.peek = peek;
    this.props.onPeek?.(peek ? rect : null);
  }

  render() {
    this.timers?.resume();
    return timed("sidebar", () => this.build());
  }

  build() {
    if (!this.handlers) return div();
    const paint = paintOf(this.props.look);
    const state = this.props.state ?? "open";
    if (!paint || state === "hidden") return div();
    if (state !== "rail") this.setPeek(false, null);
    const rect = { ...DEFAULT_RECT, ...this.props.rect };
    const compact = state === "rail" && !this.peek;
    const width = widthOf(state, this.peek, rect);
    const ctx = this.context(paint, compact, width);
    const frame = drawer(paint, rect, width, {
      blur: this.props.blur,
      transition: this.props.transition,
      onHover: (hovered, cx) => {
        if (state !== "rail" || hovered === this.peek) return;
        this.setPeek(
          hovered,
          makeRect(rect.left, rect.top, widthOf(state, true, rect), rect.height)
        );
        cx.notify();
      },
    });
    const body = compact ? this.railBody(ctx, rect) : this.openBody(ctx, rect);
    const room = insetsOf(paint.style, paint.frame);
    const menu = this.pointerMenu(ctx, rect);
    return frame
      .child(
        v_flex()
          .absolute()
          .left(room.left)
          .top(room.top)
          .bottom(room.bottom)
          .w(width - room.left - room.right)
          .child(body)
      )
      .when(menu !== null, (el) => el.child(menu));
  }

  pointerMenu(ctx, rect) {
    const row = this.menu?.at === undefined ? undefined : this.agentRows.get(this.menu.key);
    if (row === undefined) return null;
    return pointerAgentMenu({
      row,
      origin: { x: rect.left, y: rect.top },
      paint: ctx.paint,
      model: { look: ctx.look, menu: this.menu, menuFocus: this.menuFocus },
      handlers: this.agentHandlers,
    });
  }
}
