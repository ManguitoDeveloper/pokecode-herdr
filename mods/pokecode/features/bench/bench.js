import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, readTextFile } from "herdr";
import { exec } from "../../shared/lib/io/commands.js";
import { paintOf } from "../../shared/ui/bands.js";
import { menuLayer } from "../../shared/ui/menu-layer.js";
import { BENCH_CHORDS, BENCH_CONTEXT, benchAction, bindBenchKeys } from "./keys.js";
import { Look } from "./theme.js";
import { boxWidth, confirmBox, initialConfirm, reduceConfirm } from "./confirm.js";
import { normalizeGallery, pruneCache } from "./galleryio.js";
import { readBenchText } from "./benchsettings.js";
import { MermaidRenderer } from "./mermaid.js";
import { RepoStore } from "./repostore.js";
import { spaceRootOf, workRoot } from "./workroot.js";
import {
  decorate,
  isIgnored,
  markFor,
  markSources,
  relativePath,
  sameSources,
  toneOf,
} from "./fsutil.js";
import { changeTotals } from "./scmmodel.js";
import { EDGE_ZONE } from "./splitmodel.js";
import {
  Inbox,
  BENCH_CACHE,
  SAVE_DELAY_MS,
  SAVE_WAIT_MS,
  STORAGE_KEY,
  Tabs,
  VIEWS,
  VIEW_META,
  absolutePath,
  activeOf,
  beyondThreshold,
  buildSnapshot,
  changedSide,
  clampViewWidth,
  closeSpec,
  dirname,
  dividerFraction,
  dropRect,
  editorArgv,
  editorFallbackArgv,
  filePathOf,
  footerEntries,
  groupRects,
  groupRoom,
  isNarrow,
  isSafeOpenPath,
  nextIn,
  parseCommand,
  parseSnapshot,
  planOpen,
  resolveConfig,
  tabTitle,
} from "./benchmodel.js";
import {
  DIVIDER_WIDTH,
  HEADER_HEIGHT,
  RAIL_HEIGHT,
  TAB_BAR_HEIGHT,
  controlButton,
  divider,
  dropHighlight,
  editorOffset,
  emptyText,
  footerHints,
  ghostChip,
  glyphUrl,
  goneCard,
  headerBand,
  iconUrl,
  popoverMenu,
  railButton,
  shownViewWidth,
  sidebarToggle,
  tabChip,
} from "./chrome.js";
import {
  MAX_ATTACHMENTS,
  MAX_LAUNCH,
  fileRef,
  menuEntries,
  payloadOf,
  pinnedArgv,
  planAction,
  revealArgv,
} from "./refs.js";
import { SHOWN_NOTICE, createGuard, refusedNotice } from "./guard.js";
import { MENU_GRACE_MS, contextMenu, firstEnabled, menuKey, placeMenu } from "./contextmenu.js";
import { DOCK_RADIUS, dockSurface, glassSurface } from "./glass.js";
import { PALETTE_MODULE, VIEW_MODULES, hintsOf, panelModule, tabIconId } from "./registry.js";
import { sharedProblems } from "./problemspanel.js";
import { TabProblems } from "./tabproblems.js";
import { RECENT_KEY, RECENT_KINDS, parseRecent, pushRecent } from "./palettemodel.js";

const BORDER = 0;
const DRAG_START = 4;
const NOTICE_MS = 4000;
const EMPTY_GROUP_TEXT = "Open a file · ⌘P";
const VIEW_HINTS = [
  { keys: "⌘⌥[ ⌘⌥]", label: "Views" },
  { keys: "⌘E", label: "Sidebar" },
];
const AXIS_KEYS = { row: "x", column: "y" };
const GIT_READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];
const HASH = /^[0-9a-f]{40}$/;
const KEEPS_FOCUS = ["sidebar"];
const EDITOR_COMMANDS = [
  "closetab",
  "save",
  "find",
  "split-right",
  "split-down",
  "tab-prev",
  "tab-next",
  "group",
];
const DRAIN_BURST = 64;
const READY_WAIT_MS = 4000;
const PRUNED_CACHES = ["containers", "stage", "mermaid"];
const RELEASED = /has been released/;
const OPEN_TIMEOUT_MS = 15000;
const OPEN_FAILED = "Could not open that.";

function skippedNotice(count) {
  return `Used the first ${MAX_LAUNCH}, skipped ${count} more.`;
}

const REF_MENU_ID = "bench-ref-menu";
const TAB_MENU_ID = "bench-tab-menu";
const KEY_MENU_POINT = { x: 28, y: HEADER_HEIGHT + 28 };
const EXTRA_GROUP = 0.5;
const REVEAL_NOTICES = Object.freeze({
  file: "Outside the Explorer folder — opened in a tab",
  folder: "That folder is outside the Explorer",
});
const TAB_REF_ENTRIES = ["attach", "open", "preview", "reveal", "relative"];

const COMMAND_HANDLERS = {
  view: (bench, command, cx) => bench.setView(command.view, cx),
  group: (bench, command, cx) => bench.focusGroupNumber(command.index, cx),
  closetab: (bench, _command, cx) => bench.closeActiveTab(cx),
  save: (bench, _command, cx) => bench.sendPanelCommand("save", cx),
  find: (bench, _command, cx) => bench.find(cx),
  goto: (bench, _command, cx) => bench.togglePalette(cx),
  "split-right": (bench, _command, cx) => bench.splitActive("right", cx),
  "split-down": (bench, _command, cx) => bench.splitActive("down", cx),
  "tab-prev": (bench, _command, cx) => bench.cycleTabs(-1, cx),
  "tab-next": (bench, _command, cx) => bench.cycleTabs(1, cx),
  "view-prev": (bench, _command, cx) => bench.setView(nextIn(VIEWS, bench.view, -1), cx),
  "view-next": (bench, _command, cx) => bench.setView(nextIn(VIEWS, bench.view, 1), cx),
  sidebar: (bench, _command, cx) => bench.setCollapsed(!bench.collapsed, cx),
};

const INBOX_HANDLERS = {
  open: (bench, item, cx) => bench.open(item.request, cx),
  close: (bench, item, cx) => bench.closeTab(item.key, cx),
  pin: (bench, item, cx) => bench.pinTab(item.key, cx),
  dirty: (bench, item, cx) => bench.markDirty(item.key, item.dirty, cx),
  notice: (bench, item, cx) => bench.say(item.text, cx),
  repaint: (_bench, _item, cx) => cx.notify(),
  palette: (bench, _item, cx) => bench.closePalette(cx),
  problems: (bench, _item, cx) => bench.refreshProblems(cx),
  look: (bench, _item, cx) => bench.relook(cx),
  savefail: (bench, item, cx) => bench.saveFailed(item.key, cx),
};

function makeHost(bench) {
  return {
    store: bench.store,
    settled: () => bench.settled,
    get look() {
      return bench.look;
    },
    get config() {
      return bench.config;
    },
    open: (request) => bench.inbox.post({ type: "open", request }),
    close: (key) => bench.inbox.post({ type: "close", key }),
    pin: (key) => bench.inbox.post({ type: "pin", key }),
    setDirty: (key, dirty) => bench.inbox.post({ type: "dirty", key, dirty }),
    say: (text) => bench.inbox.post({ type: "notice", text }),
    saved: (path) => bench.saved(path),
    saveFailed: (key) => bench.inbox.post({ type: "savefail", key }),
    onClose: (key, closer) => bench.closers.set(key, closer),
    onSaved: (listener) => bench.onSaved(listener),
    closePalette: () => bench.inbox.post({ type: "palette" }),
    reduceMotion: () => bench.look.reduceMotion(),
    mermaid: new MermaidRenderer(),
    get problems() {
      return sharedProblems(bench.config);
    },
    refs: {
      menu: (refs, event, options) => bench.openRefMenu(refs, event, options),
      press: (refs, event) => bench.pressRefs(refs, event),
      dragged: () => bench.props.handlers?.drag?.dragged?.() === true,
      attach: (refs, cx) => bench.attachRefs(refs, cx),
      active: () => bench.refMenu !== null,
    },
  };
}

function withExtras(entries, extras) {
  if (extras.length === 0) return entries;
  return [
    entries[0],
    ...extras.map((extra) => ({ group: EXTRA_GROUP, ...extra })),
    ...entries.slice(1),
  ];
}

const EFFECTS = {
  attach: (bench, effect, cx, options) => bench.attachEffect(effect, cx, options),
  launch: (bench, effect, cx) => bench.launchEffect(effect, cx),
  exec: (bench, effect, cx) => bench.runArgv(effect, cx),
  copy: (bench, effect, cx) => {
    cx.write_to_clipboard(effect.text);
    bench.say(effect.label, cx);
  },
  url: (_bench, effect, cx) => cx.open_url(effect.url),
  say: (bench, effect, cx) => bench.say(effect.text, cx),
};

function pickView(passed, saved) {
  if (VIEWS.includes(passed)) return passed;
  if (VIEWS.includes(saved)) return saved;
  return "explorer";
}

function sameViewProps(a, b) {
  return (
    a.focused === b.focused &&
    a.visible === b.visible &&
    a.lookTick === b.lookTick &&
    a.active === b.active &&
    a.root === b.root &&
    a.command === b.command
  );
}

function sameProps(a, b) {
  return (
    a.request === b.request &&
    a.focused === b.focused &&
    a.visible === b.visible &&
    a.command === b.command &&
    a.lookTick === b.lookTick
  );
}

async function pathExists(path) {
  try {
    const result = await exec("/bin/test", ["-e", path]);
    return result.code === 0;
  } catch {
    return false;
  }
}

async function lastCommitOf(path, cwd) {
  try {
    const result = await exec("git", [...GIT_READ, "log", "-1", "--format=%H", "--", path], {
      cwd,
    });
    const hash = result.stdout.trim();
    if (result.code === 0 && HASH.test(hash)) return hash;
    return null;
  } catch {
    return null;
  }
}

function sizeOf(rect) {
  if (!rect) return null;
  return { width: rect.width, height: rect.height };
}

export default class Bench extends View {
  init(given, cx) {
    const initial = given ?? {};
    this.props = initial;
    this.config = { ...resolveConfig(null), writesBlocked: true };
    this.settled = new Promise((resolve) => {
      this.settle = resolve;
    });
    this.look = new Look({ dir: this.config.pokecodeDir });
    this.inbox = new Inbox();
    this.handle = cx.focus_handle();
    this.store = new RepoStore(this.config);
    this.spaceRoot = spaceRootOf(initial.root);
    this.store.setRoot(this.spaceRoot);
    this.pathGuard = createGuard({
      exec: (command, args, options) => exec(command, args, options),
    });
    this.host = makeHost(this);
    this.panels = new Map();
    this.viewEntities = new Map();
    this.faces = null;
    this.size = sizeOf(initial.rect);
    this.editorSize = null;
    this.drag = null;
    this.press = null;
    this.menu = null;
    this.refMenu = null;
    this.pointer = null;
    this.menuHandle = cx.focus_handle();
    this.palette = null;
    this.lastTokens = null;
    this.lookTick = 0;
    this.lastThemeKey = null;
    this.lookPending = false;
    this.recents = parseRecent(localStorage.getItem(RECENT_KEY));
    this.notice = null;
    this.commands = new Map();
    this.viewCommands = new Map();
    this.tabMarks = { sources: [], marks: decorate([]) };
    this.closers = new Map();
    this.discards = new Set();
    this.commandSeq = 0;
    this.savedListeners = new Set();
    this.guard = null;
    this.unsubscribe = null;
    this.saveTask = null;
    this.closed = false;
    this.problemsPending = false;
    this.problems = new TabProblems({
      service: () => sharedProblems(this.config),
      store: this.store,
      runtime: { spawn: (task) => cx.spawn(task), sleep: (ms) => cx.sleep(ms) },
      ping: () => this.problemsChanged(),
    });
    this.surface = "view";
    this.runtime = cx;
    this.restore(initial);
    this.attach(initial.bridge);
    bindBenchKeys(cx);
    this.mount(cx);
    if (checking()) return;
    this.unsubscribe = this.store.subscribe(this, cx);
    cx.spawn((task) => this.boot(initial, task));
    cx.spawn((task) => this.drain(task));
  }

  attach(bridge) {
    if (!bridge) return;
    bridge.take = (name) => this.take(name);
    bridge.state = () => this.probeState();
    bridge.open = (raw) => this.openRequest(raw);
    bridge.show = (view) => this.showView(view);
    bridge.attach = (refs, options) => this.attachRefs(refs, this.runtime, options);
  }

  update(next) {
    const was = this.props;
    const before = this.size;
    this.props = next;
    this.size = sizeOf(next.rect);
    if (next.closing === true) {
      this.close(this.runtime);
      return;
    }
    this.followSpace(next.root);
    if (next.inFront !== was.inFront) this.repaintChildren(this.runtime);
    const opened = next.open === true && was.open !== true;
    if (opened) this.surface = "view";
    if (next.open !== true && was.open === true) this.rest();
    const resized = before?.width !== this.size?.width || before?.height !== this.size?.height;
    if (next.open !== was.open || resized)
      this.runtime.spawn((task) => this.shownChanged(task, opened));
  }

  repaintChildren(cx) {
    for (const record of [...this.panels.values(), ...this.viewEntities.values()])
      if (record.entity) cx.notify(record.entity);
    if (this.palette !== null) cx.notify(this.palette);
  }

  followSpace(root) {
    const next = spaceRootOf(root);
    if (next === this.spaceRoot) return;
    this.spaceRoot = next;
    this.store.setRoot(next);
    this.pushProps();
  }

  rest() {
    this.dropPalette();
    this.surface = "hidden";
    this.menu = null;
    this.refMenu = null;
    this.drag = null;
    this.press = null;
  }

  shown() {
    return this.props.open === true;
  }

  shownChanged(cx, opened) {
    this.store.visible(this.storeVisible());
    this.pushProps();
    if (opened) this.handle.focus();
    cx.notify();
  }

  restore(initial) {
    const snapshot = parseSnapshot(localStorage.getItem(STORAGE_KEY));
    this.view = pickView(initial.view, snapshot?.view);
    this.viewWidth = clampViewWidth(
      snapshot?.viewWidth ?? this.config.window.viewWidth,
      this.config
    );
    this.collapsed = snapshot?.collapsed === true;
    this.tabs = Tabs.restore(snapshot?.tabs ?? null);
  }

  mount(cx) {
    this.ensureView(this.view, cx);
    this.syncPanels(cx);
  }

  async boot(initial, cx) {
    const text = await readBenchText(readTextFile, appHome());
    this.adoptConfig(resolveConfig(text));
    this.settle();
    this.look.onLook(cx);
    await this.pruneCaches();
    this.store.visible(this.storeVisible());
    cx.notify();
    if (initial.request) {
      await Promise.race([this.store.ready?.(), cx.sleep(READY_WAIT_MS)]);
      await this.openPath(initial.request, cx);
    }
  }

  async pruneCaches() {
    const gallery = normalizeGallery(this.config.gallery);
    const now = Date.now();
    for (const sub of PRUNED_CACHES)
      await pruneCache(exec, `${appHome()}/${BENCH_CACHE}/${sub}`, gallery, now);
  }

  adoptConfig(config) {
    if (config.pokecodeDir !== this.look.dir) {
      this.look.stop();
      this.look = new Look({ dir: config.pokecodeDir });
    }
    this.config = config;
    this.viewWidth = clampViewWidth(this.viewWidth, config);
  }

  probeState() {
    return {
      open: this.shown(),
      collapsed: this.collapsed,
      surface: this.surface,
      focused: this.handle.is_focused(),
    };
  }

  take(name) {
    const command = parseCommand(name);
    if (command === null || !this.shown() || !this.accepts(command)) return false;
    this.dispatch(name, this.runtime);
    return true;
  }

  accepts(command) {
    if (command.type === "group") return command.index < this.tabs.state.groups.length;
    if (!EDITOR_COMMANDS.includes(command.type)) return true;
    if (command.type === "find" && this.explorerFocused()) return true;
    return this.tabs.activeKey() !== null;
  }

  async dispatch(name, cx) {
    const command = parseCommand(name);
    if (command === null) return;
    if (command.type !== "goto") this.closePalette(cx);
    if (!EDITOR_COMMANDS.includes(command.type) && !KEEPS_FOCUS.includes(command.type))
      this.handle.focus();
    try {
      await COMMAND_HANDLERS[command.type](this, command, cx);
    } catch (error) {
      this.say(`${name} failed: ${error.message}`, cx);
    }
  }

  async drain(cx) {
    let handled = 0;
    for (;;) {
      const item = await this.inbox.next();
      this.handleItem(item, cx);
      handled += 1;
      if (handled % DRAIN_BURST === 0) await cx.sleep(0);
    }
  }

  handleItem(item, cx) {
    try {
      INBOX_HANDLERS[item.type]?.(this, item, cx);
    } catch (error) {
      this.say(`${item.type} failed: ${error.message}`, cx);
    }
  }

  storeChanged(_cx) {
    this.problems.sync();
  }

  problemsChanged() {
    if (this.problemsPending) return;
    this.problemsPending = true;
    this.inbox.post({ type: "problems" });
  }

  watchLook(tokens, themeKey) {
    if (this.lastTokens === tokens && this.lastThemeKey === themeKey) return;
    const first = this.lastTokens === null;
    this.lastTokens = tokens;
    this.lastThemeKey = themeKey;
    if (first || this.lookPending) return;
    this.lookPending = true;
    this.inbox.post({ type: "look" });
  }

  relook(cx) {
    this.lookPending = false;
    this.lookTick += 1;
    this.palette?.set_props({
      host: this.host,
      focused: this.surface === "palette",
      recent: this.recents,
      lookTick: this.lookTick,
    });
    this.syncPanels(cx);
    cx.notify();
  }

  refreshProblems(cx) {
    this.problemsPending = false;
    cx.notify();
  }

  narrow() {
    return isNarrow(this.size, this.shownViewWidth());
  }

  shownViewWidth() {
    return shownViewWidth(this.collapsed, this.viewWidth);
  }

  setCollapsed(collapsed, cx) {
    if (this.collapsed === collapsed) return;
    this.collapsed = collapsed;
    if (collapsed && this.surface === "view") {
      this.surface = "editor";
      this.handle.focus();
    }
    this.persistSoon(cx);
    this.pushProps();
    cx.notify();
  }

  viewShown() {
    return this.shown() && (!this.narrow() || this.surface === "view");
  }

  editorShown() {
    return this.shown() && (!this.narrow() || this.surface !== "view");
  }

  showsCode() {
    if (!this.editorShown()) return false;
    return this.tabs.activeKeys().some((key) => this.tabs.request(key).kind === "code");
  }

  async close(_cx) {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.problems.stop();
    this.saveTask?.cancel();
    this.persist();
    this.look.stop();
    this.store.visible(false);
    this.retireAll();
  }

  snapshotText() {
    return buildSnapshot(this, Date.now());
  }

  persist() {
    if (checking()) return;
    this.saveTask = null;
    localStorage.setItem(STORAGE_KEY, this.snapshotText());
    localStorage.setItem(RECENT_KEY, JSON.stringify(this.recents));
  }

  persistSoon(cx) {
    if (this.saveTask !== null || checking()) return;
    this.saveTask = cx.timer.after(SAVE_DELAY_MS, () => this.persist());
  }

  say(text, cx) {
    this.notice = text;
    cx.notify();
    cx.timer.after(NOTICE_MS, (task) => {
      if (this.notice !== text) return;
      this.notice = null;
      task.notify();
    });
  }

  storeVisible() {
    return (
      this.shown() && (this.palette !== null || this.view === "scm" || this.view === "explorer")
    );
  }

  typefaces() {
    if (this.faces?.look !== this.look || this.faces.version !== this.look.version) {
      this.faces = { look: this.look, version: this.look.version, value: this.look.fonts() };
    }
    return this.faces.value;
  }

  ensureView(name, cx) {
    if (this.viewEntities.has(name)) return;
    const module = VIEW_MODULES[name];
    this.viewEntities.set(name, {
      entity: cx.new(module.default, this.viewProps(name)),
      props: this.viewProps(name),
    });
  }

  activePath() {
    const key = this.tabs.activeKey();
    if (key === null) return null;
    return filePathOf(this.tabs.request(key));
  }

  viewProps(name) {
    return {
      host: this.host,
      view: name,
      focused: this.surface === "view" && !this.collapsed && this.view === name,
      visible: this.viewShown() && !this.collapsed && this.view === name,
      lookTick: this.lookTick,
      active: this.activePath(),
      root: this.spaceRoot,
      command: this.viewCommands.get(name) ?? null,
    };
  }

  isFocused(key) {
    return this.surface === "editor" && key === this.tabs.activeKey();
  }

  commandFor(key) {
    return this.commands.get(key) ?? null;
  }

  panelShown(key) {
    return this.editorShown() && this.tabs.activeKeys().includes(key);
  }

  panelProps(key) {
    return {
      host: this.host,
      key,
      request: this.tabs.request(key),
      focused: this.isFocused(key),
      visible: this.panelShown(key),
      command: this.commandFor(key),
      lookTick: this.lookTick,
    };
  }

  ensurePanel(key, cx) {
    if (this.panels.has(key)) return;
    const module = panelModule(this.tabs.request(key));
    if (!module) {
      this.panels.set(key, { entity: null, props: null });
      return;
    }
    const props = this.panelProps(key);
    this.panels.set(key, { entity: cx.new(module.default, props), props });
  }

  syncPanels(cx) {
    for (const key of this.tabs.takeRemoved()) this.discardPanel(key);
    for (const key of this.tabs.activeKeys()) this.ensurePanel(key, cx);
    this.pushProps();
  }

  discardPanel(key) {
    const record = this.panels.get(key);
    this.panels.delete(key);
    this.commands.delete(key);
    this.runCloser(key, "tab");
    if (!record?.entity) return;
    try {
      this.signalClosing(record);
    } catch (error) {
      this.reportClose(error);
    } finally {
      record.entity.release();
    }
  }

  runCloser(key, reason) {
    const closer = this.closers.get(key);
    const why = this.discards.has(key) ? "tab" : reason;
    this.closers.delete(key);
    this.discards.delete(key);
    if (closer === undefined) return;
    try {
      closer(why);
    } catch (error) {
      this.reportClose(error);
    }
  }

  reportClose(error) {
    this.inbox.post({ type: "notice", text: `A panel did not close cleanly: ${error.message}` });
  }

  signalClosing(record) {
    if (record.entity === null) return;
    record.entity.set_props({ ...record.props, visible: false, closing: true });
  }

  retireAll() {
    for (const key of [...this.closers.keys()]) this.runCloser(key, "window");
    for (const record of this.panels.values()) this.signalClosing(record);
    for (const record of this.viewEntities.values()) this.signalClosing(record);
  }

  pushProps() {
    for (const [key, record] of [...this.panels]) {
      if (record.entity === null) continue;
      const next = this.panelProps(key);
      if (sameProps(record.props, next)) continue;
      record.props = { ...next, command: null };
      if (!this.updateEntity(record.entity, next)) this.revivePanel(key);
    }
    this.commands.clear();
    this.problems.want(!checking() && this.showsCode());
    for (const [name, record] of [...this.viewEntities]) {
      const next = this.viewProps(name);
      if (sameViewProps(record.props, next)) continue;
      record.props = { ...next, command: null };
      if (!this.updateEntity(record.entity, next)) this.reviveView(name);
    }
    this.viewCommands.clear();
  }

  updateEntity(entity, props) {
    try {
      entity.set_props(props);
      return true;
    } catch (error) {
      if (!RELEASED.test(String(error?.message ?? error))) throw error;
      return false;
    }
  }

  revivePanel(key) {
    this.panels.delete(key);
    this.ensurePanel(key, this.runtime);
  }

  reviveView(name) {
    this.viewEntities.delete(name);
    this.ensureView(name, this.runtime);
  }

  afterTabs(cx) {
    this.syncPanels(cx);
    this.persistSoon(cx);
    cx.notify();
  }

  open(request, cx) {
    const key = this.tabs.open(request);
    if (key === null || !this.tabs.keys().includes(key)) return null;
    this.noteRecent(this.tabs.request(key));
    this.surface = "editor";
    this.afterTabs(cx);
    return key;
  }

  noteRecent(request) {
    if (!RECENT_KINDS.includes(request.kind) || checking()) return;
    const path = absolutePath(request, this.store.repos());
    if (path === null) return;
    this.recents = pushRecent(this.recents, path);
  }

  openRequest(raw) {
    this.runtime.spawn((task) => this.openPath(raw, task));
  }

  showView(view) {
    this.setView(view, this.runtime);
  }

  async openPath(raw, cx) {
    if (raw?.reveal === true) {
      await this.revealPath(raw, cx);
      return;
    }
    const facts = await this.factsFor(raw);
    const plan = planOpen(raw, facts, this.config);
    if (plan === null) {
      this.say("That path cannot be opened here.", cx);
      return;
    }
    this.open(plan, cx);
  }

  async revealPath(raw, cx) {
    const root = workRoot(this.config, this.spaceRoot);
    const inside =
      typeof root === "string" &&
      root !== "" &&
      isSafeOpenPath(raw.path) &&
      relativePath(root, raw.path) !== null;
    if (inside) {
      this.setView("explorer", cx);
      this.viewCommands.set("explorer", {
        ...this.makeCommand("reveal", "explorer"),
        path: raw.path,
        folder: raw.folder === true,
        line: raw.line ?? null,
      });
      this.syncPanels(cx);
      cx.notify();
      return;
    }
    if (raw.folder === true) {
      this.say(REVEAL_NOTICES.folder, cx);
      return;
    }
    await this.openPath({ path: raw.path, line: raw.line }, cx);
    this.say(REVEAL_NOTICES.file, cx);
  }

  async factsFor(raw) {
    const facts = { repo: null, side: null, exists: true, lastCommit: null };
    if (!isSafeOpenPath(raw?.path)) return facts;
    facts.repo = this.store.repoOf(raw.path);
    facts.side = changedSide(facts.repo, raw.path);
    facts.exists = await pathExists(raw.path);
    if (!facts.exists)
      facts.lastCommit = await lastCommitOf(raw.path, facts.repo?.root ?? dirname(raw.path));
    return facts;
  }

  setView(view, cx) {
    this.setCollapsed(false, cx);
    this.view = view;
    this.surface = "view";
    this.menu = null;
    this.ensureView(view, cx);
    this.store.visible(this.storeVisible());
    this.pushProps();
    this.persistSoon(cx);
    this.props.handlers?.viewed?.(view);
    cx.notify();
  }

  chooseView(view, cx) {
    this.handle.focus();
    if (!this.collapsed && this.view === view) {
      this.setCollapsed(true, cx);
      return;
    }
    this.setView(view, cx);
  }

  focusSurface(surface, cx) {
    if (this.surface === surface) return;
    this.surface = surface;
    this.pushProps();
    cx.notify();
  }

  focusGroupAt(index, cx) {
    if (this.surface === "editor" && this.tabs.focusedIndex() === index) return;
    this.tabs.focusGroup(index);
    this.surface = "editor";
    this.afterTabs(cx);
  }

  focusGroupNumber(index, cx) {
    if (!this.tabs.focusGroup(index)) {
      this.say(`There is no group ${index + 1}.`, cx);
      return;
    }
    this.surface = "editor";
    this.afterTabs(cx);
  }

  pressTab(key, event, cx) {
    this.handle.focus();
    this.tabs.activate(key);
    if (event.click_count === 2) this.tabs.pin(key);
    this.surface = "editor";
    this.menu = null;
    this.press = { key, from: event.position };
    this.afterTabs(cx);
  }

  closeTab(key, cx) {
    this.closeKeys([key], cx);
  }

  closeActiveTab(cx) {
    const key = this.tabs.activeKey();
    if (key === null) return;
    this.closeKeys([key], cx);
  }

  closeKeys(keys, cx) {
    this.guardDirty(keys, (task) => this.dropKeys(keys, task), cx);
  }

  dropKeys(keys, cx) {
    for (const key of keys) this.tabs.close(key);
    this.afterTabs(cx);
  }

  guardDirty(keys, proceed, cx) {
    const dirty = keys.filter((key) => this.tabs.isDirty(key));
    if (dirty.length === 0) return proceed(cx);
    if (this.guard !== null) return null;
    const names = dirty.map((key) => tabTitle(this.tabs.request(key)));
    this.guard = { dirty, proceed, spec: closeSpec(names), state: initialConfirm(), waiting: null };
    this.handle.focus();
    cx.notify();
    return null;
  }

  resolveGuard(choice, cx) {
    const guard = this.guard;
    if (guard === null || guard.waiting !== null) return;
    if (choice === "save") {
      this.saveGuarded(guard, cx);
      return;
    }
    this.guard = null;
    cx.notify();
    if (choice !== "discard") return;
    for (const key of guard.dirty) this.discards.add(key);
    guard.proceed(cx);
  }

  saveGuarded(guard, cx) {
    guard.waiting = new Set(guard.dirty);
    for (const key of guard.dirty) this.commands.set(key, this.makeCommand("save", key));
    this.pushProps();
    cx.timer.after(SAVE_WAIT_MS, (task) => this.abandonGuard(guard, task));
    cx.notify();
  }

  saveFailed(key, cx) {
    const guard = this.guard;
    if (guard === null || guard.waiting === null || !guard.waiting.has(key)) return;
    this.guard = null;
    this.tabs.activate(key);
    this.surface = "editor";
    this.afterTabs(cx);
    this.say(`Not closed: ${tabTitle(this.tabs.request(key))} could not be saved.`, cx);
  }

  abandonGuard(guard, cx) {
    if (this.guard !== guard) return;
    this.guard = null;
    this.say("Not closed: some changes could not be saved.", cx);
  }

  settleGuard(key, cx) {
    const guard = this.guard;
    if (guard === null || guard.waiting === null) return;
    guard.waiting.delete(key);
    if (guard.waiting.size > 0) return;
    this.guard = null;
    guard.proceed(cx);
  }

  guardKey(event, cx) {
    cx.stop_propagation();
    if (this.guard.waiting === null) {
      const outcome = reduceConfirm(this.guard.state, event.key, this.guard.spec.choices);
      this.guard = { ...this.guard, state: outcome.state };
      if (outcome.result !== null) this.resolveGuard(outcome.result, cx);
    }
    cx.notify();
  }

  hoverGuard(index, cx) {
    if (this.guard === null || this.guard.waiting !== null || this.guard.state.index === index)
      return;
    this.guard = { ...this.guard, state: { index } };
    cx.notify();
  }

  pinTab(key, cx) {
    this.tabs.pin(key);
    cx.notify();
  }

  markDirty(key, dirty, cx) {
    this.tabs.setDirty(key, dirty);
    cx.notify();
    if (!dirty) this.settleGuard(key, cx);
  }

  saved(path) {
    for (const listener of [...this.savedListeners]) {
      try {
        listener(path);
      } catch (error) {
        this.inbox.post({ type: "notice", text: `A save hook failed: ${error.message}` });
      }
    }
  }

  onSaved(listener) {
    this.savedListeners.add(listener);
    return () => this.savedListeners.delete(listener);
  }

  cycleTabs(step, cx) {
    this.tabs.cycle(step);
    this.surface = "editor";
    this.afterTabs(cx);
  }

  splitActive(direction, cx) {
    const key = this.tabs.activeKey();
    if (key === null) {
      this.say("Open a tab to split.", cx);
      return;
    }
    const message = this.tabs.splitKey(key, direction);
    this.afterTabs(cx);
    if (message !== null) this.say(message, cx);
  }

  explorerFocused() {
    return this.viewShown() && this.surface === "view" && this.view === "explorer";
  }

  find(cx) {
    if (!this.explorerFocused()) {
      this.sendPanelCommand("find", cx);
      return;
    }
    this.viewCommands.set("explorer", this.makeCommand("find", "explorer"));
    this.syncPanels(cx);
    cx.notify();
  }

  sendPanelCommand(name, cx) {
    const key = this.tabs.activeKey();
    if (key === null) {
      this.say("Open a tab first.", cx);
      return;
    }
    this.commands.set(key, this.makeCommand(name, key));
    this.surface = "editor";
    this.afterTabs(cx);
  }

  makeCommand(name, key) {
    this.commandSeq += 1;
    return { seq: this.commandSeq, name, key };
  }

  togglePalette(cx) {
    if (this.palette !== null) {
      this.closePalette(cx);
      return;
    }
    this.palette = cx.new(PALETTE_MODULE.default, {
      host: this.host,
      focused: true,
      recent: this.recents,
    });
    this.surface = "palette";
    this.store.visible(this.storeVisible());
    cx.notify();
  }

  dropPalette() {
    if (this.palette === null) return;
    this.palette.release();
    this.palette = null;
  }

  closePalette(cx) {
    if (this.palette === null) return;
    this.dropPalette();
    this.surface = "editor";
    this.store.visible(this.storeVisible());
    this.handle.focus();
    this.pushProps();
    cx.notify();
  }

  hide() {
    this.props.handlers?.hide?.();
  }

  async openExternal(request, cx) {
    const path = absolutePath(request, this.store.repos());
    const argv = editorArgv(this.config, path, request.line ?? null, request.col ?? null);
    if (argv === null) {
      this.say("That tab has no file to open.", cx);
      return;
    }
    try {
      await exec(argv[0], argv.slice(1));
    } catch {
      const fallback = editorFallbackArgv(this.config, path);
      await exec(fallback[0], fallback.slice(1));
    }
  }

  openMenu(key, index, event, cx) {
    this.surface = "editor";
    this.tabs.activate(key);
    this.menu = { key, index, point: this.panelPoint(event.position) };
    this.afterTabs(cx);
  }

  dismissMenu(cx) {
    if (this.menu === null) return;
    this.menu = null;
    cx.notify();
  }

  refHosts() {
    const hosts = this.config.github?.hosts;
    if (!Array.isArray(hosts)) return [];
    return hosts.filter((host) => typeof host === "string").map((host) => host.toLowerCase());
  }

  keyAnchor() {
    const local = this.pointer === null ? null : this.panelPoint(this.pointer);
    const size = this.size;
    if (
      local === null ||
      size === null ||
      local.x < 0 ||
      local.y < 0 ||
      local.x > size.width ||
      local.y > size.height
    )
      return KEY_MENU_POINT;
    return local;
  }

  openRefMenu(refs, event, options = {}) {
    const base = menuEntries(refs, { hosts: this.refHosts() });
    if (base.length === 0) return;
    const entries = withExtras(base, options.extras ?? []);
    let at = this.keyAnchor();
    if (event?.position) at = this.panelPoint(event.position);
    this.menu = null;
    this.refMenu = {
      refs,
      entries,
      index: firstEnabled(entries),
      point: placeMenu(at),
      restore: options.restore ?? null,
      openedAt: Date.now(),
    };
    this.menuHandle.focus();
    this.inbox.post({ type: "repaint" });
  }

  closeRefMenu(cx) {
    const menu = this.refMenu;
    if (menu === null) return;
    this.refMenu = null;
    cx.notify();
    menu.restore?.();
  }

  pickRefEntry(entry, cx, { mouse = false } = {}) {
    const menu = this.refMenu;
    if (menu === null || entry === undefined || entry.disabled === true) return;
    if (mouse && Date.now() - menu.openedAt < MENU_GRACE_MS) return;
    this.closeRefMenu(cx);
    if (entry.run !== undefined) {
      entry.run(cx);
      return;
    }
    this.runPlan(planAction(entry.id, menu.refs, { hosts: this.refHosts() }), cx);
  }

  hoverRefEntry(entry, cx) {
    const menu = this.refMenu;
    if (menu === null) return;
    const index = menu.entries.indexOf(entry);
    if (index < 0 || index === menu.index) return;
    this.refMenu = { ...menu, index };
    cx.notify();
  }

  refMenuKey(event, cx) {
    const menu = this.refMenu;
    if (menu === null) return;
    const outcome = menuKey(menu.entries, menu.index, event.key);
    if (!outcome.handled) return;
    cx.stop_propagation();
    if (outcome.action === "close") {
      this.closeRefMenu(cx);
      return;
    }
    if (outcome.action === "pick") {
      this.pickRefEntry(menu.entries[menu.index], cx);
      return;
    }
    this.refMenu = { ...menu, index: outcome.index };
    cx.notify();
  }

  runPlan(plan, cx, options) {
    for (const effect of plan) EFFECTS[effect.type](this, effect, cx, options);
  }

  async spawnArgv(argv) {
    if (argv === null) return false;
    try {
      const result = await exec(argv[0], argv.slice(1), { timeout: OPEN_TIMEOUT_MS });
      return result.code === 0;
    } catch {
      return false;
    }
  }

  runArgv(effect, cx) {
    cx.spawn(async (task) => {
      const worked = await this.spawnArgv(effect.argv);
      if (!worked) this.say(OPEN_FAILED, task);
      if (worked && effect.skipped > 0) this.say(skippedNotice(effect.skipped), task);
    });
  }

  launchEffect(effect, cx) {
    cx.spawn(async (task) => {
      const { launches, reveal } = await this.pathGuard.launchable(effect.mode, effect.refs);
      const results = [];
      for (const launch of launches)
        results.push(await this.spawnArgv(pinnedArgv(launch.app, launch.paths)));
      if (reveal.length > 0) results.push(await this.spawnArgv(revealArgv(reveal)));
      const notes = [];
      if (results.includes(false)) notes.push(OPEN_FAILED);
      if (!results.includes(false) && reveal.length > 0) notes.push(SHOWN_NOTICE);
      if (effect.skipped > 0) notes.push(skippedNotice(effect.skipped));
      if (notes.length > 0) this.say(notes.join(" "), task);
    });
  }

  attachEffect(effect, cx, options) {
    cx.spawn(async (task) => {
      const { allowed, notices } = await this.pathGuard.attachable(effect.refs);
      const items = payloadOf(allowed);
      if (items.length === 0) {
        this.say(refusedNotice(notices) ?? "Nothing to attach.", task);
        return;
      }
      const taken = this.props.handlers?.attach?.(items, options);
      if (taken !== true) {
        this.say("There is no chat to attach to.", task);
        return;
      }
      let text = "Added to the chat draft.";
      if (effect.dropped > 0)
        text = `Added ${MAX_ATTACHMENTS} to the chat draft, the rest did not fit.`;
      const refused = refusedNotice(notices);
      if (refused !== null) text = `${text} ${refused}`;
      this.say(text, task);
    });
  }

  attachRefs(refs, cx, options) {
    this.runPlan(planAction("attach", refs), cx, options);
  }

  pressRefs(refs, event) {
    this.props.handlers?.drag?.press?.(refs, event.position);
  }

  renderRefMenu(t, f) {
    const { entries, index, point } = this.refMenu;
    const handlers = {
      onKey: (event, cx) => this.refMenuKey(event, cx),
      onPick: (entry, cx) => this.pickRefEntry(entry, cx, { mouse: true }),
      onHover: (entry, cx) => this.hoverRefEntry(entry, cx),
      onDismiss: (cx) => this.closeRefMenu(cx),
    };
    return menuLayer({
      id: REF_MENU_ID,
      at: point,
      content: contextMenu(t, f, {
        entries,
        index,
        handle: this.menuHandle,
        handlers,
        paint: paintOf(this.props.look ?? undefined),
      }),
    });
  }

  menuItems() {
    const { key, index } = this.menu;
    const request = this.tabs.request(key);
    const groups = this.tabs.state.groups;
    const path = absolutePath(request, this.store.repos());
    const act = (action) => (_event, cx) => {
      this.menu = null;
      action(cx);
    };
    const items = [
      { label: "Split right", onPress: act((cx) => this.splitKeyAndSay(key, "right", cx)) },
      { label: "Split down", onPress: act((cx) => this.splitKeyAndSay(key, "down", cx)) },
    ];
    groups.forEach((_group, target) => {
      if (target === index) return;
      items.push({
        label: `Move to group ${target + 1}`,
        onPress: act((cx) => this.moveTab(key, target, cx)),
      });
    });
    items.push({
      label: "Close others",
      disabled: groups[index].tabs.length < 2,
      onPress: act((cx) => this.closeOthers(key, cx)),
    });
    items.push({
      label: "Copy path",
      disabled: path === null,
      onPress: act((cx) => cx.write_to_clipboard(path)),
    });
    items.push({
      label: "Open in VS Code",
      disabled: path === null,
      onPress: act((cx) => cx.spawn((task) => this.openExternal(request, task))),
    });
    items.push(...this.refItems(path, act));
    return items;
  }

  refItems(path, act) {
    if (path === null) return [];
    const root = this.store.repoOf(path)?.root ?? null;
    const ref = fileRef({ path, relative: root === null ? null : relativePath(root, path) });
    if (ref === null) return [];
    return menuEntries([ref])
      .filter((entry) => TAB_REF_ENTRIES.includes(entry.id))
      .map((entry) => ({
        label: entry.label,
        onPress: act((cx) => this.runPlan(planAction(entry.id, [ref]), cx)),
      }));
  }

  splitKeyAndSay(key, direction, cx) {
    const message = this.tabs.splitKey(key, direction);
    this.afterTabs(cx);
    if (message !== null) this.say(message, cx);
  }

  moveTab(key, group, cx) {
    this.tabs.moveTo(key, group);
    this.afterTabs(cx);
  }

  closeOthers(key, cx) {
    const group = this.tabs.state.groups.find((entry) => entry.tabs.includes(key));
    if (group === undefined) return;
    const others = group.tabs.filter((other) => other !== key);
    this.closeKeys(others, cx);
  }

  onKey(event, cx) {
    if (this.guard !== null) {
      this.guardKey(event, cx);
      return;
    }
    if (event.key !== "escape") return;
    cx.stop_propagation();
    if (!this.dismissTop(cx)) this.hide();
    cx.notify();
  }

  dismissTop(cx) {
    if (this.props.handlers?.drag?.cancel?.() === true) return true;
    if (this.refMenu !== null) {
      this.closeRefMenu(cx);
      return true;
    }
    if (this.menu !== null) {
      this.menu = null;
      return true;
    }
    if (this.palette !== null) {
      this.closePalette(cx);
      return true;
    }
    if (this.notice !== null) {
      this.notice = null;
      return true;
    }
    return false;
  }

  startViewDrag(event) {
    this.drag = { kind: "view", from: event.position.x, start: this.viewWidth };
  }

  startGroupDrag(index, event) {
    if (this.editorSize === null) return;
    const state = this.tabs.state;
    this.drag = {
      kind: "group",
      index,
      from: event.position,
      rects: groupRects(state, this.editorSize, DIVIDER_WIDTH),
      room: groupRoom(state, this.editorSize, DIVIDER_WIDTH),
    };
  }

  panelPoint(point) {
    const origin = this.props.rect;
    if (!origin) return point;
    return { x: point.x - origin.left, y: point.y - origin.top };
  }

  toEditor(point) {
    const local = this.panelPoint(point);
    return {
      x: local.x - (BORDER + editorOffset(this.collapsed, this.viewWidth)),
      y: local.y - (BORDER + HEADER_HEIGHT),
    };
  }

  onMove(event, cx) {
    const point = event.position;
    this.pointer = point;
    const drag = this.drag;
    if (drag?.kind === "view") {
      this.viewWidth = clampViewWidth(
        drag.start + point.x - drag.from,
        this.config,
        this.size?.width ?? null
      );
      cx.notify();
      return;
    }
    if (drag?.kind === "group") {
      this.dragGroup(drag, point, cx);
      return;
    }
    if (
      drag === null &&
      this.press !== null &&
      beyondThreshold(this.press.from, point, DRAG_START)
    ) {
      this.drag = {
        kind: "tab",
        key: this.press.key,
        point: this.toEditor(point),
        zone: null,
        rects: [],
      };
    }
    if (this.drag?.kind === "tab") this.dragTab(point, cx);
  }

  dragGroup(drag, point, cx) {
    const axis = AXIS_KEYS[this.tabs.state.dir] ?? "x";
    const fraction = dividerFraction(
      this.tabs.state,
      drag.rects,
      drag.index,
      point[axis] - drag.from[axis],
      drag.room
    );
    this.tabs.resize(drag.index, fraction);
    cx.notify();
  }

  dragTab(point, cx) {
    const local = this.toEditor(point);
    const rects = groupRects(
      this.tabs.state,
      this.editorSize ?? { width: 0, height: 0 },
      DIVIDER_WIDTH
    );
    this.drag = { ...this.drag, point: local, rects, zone: this.tabs.zoneAt(local, rects) };
    cx.notify();
  }

  onRelease(cx) {
    const drag = this.drag;
    this.drag = null;
    this.press = null;
    if (drag === null) return;
    if (drag.kind === "tab") {
      const message = this.tabs.dropOn(drag.key, drag.zone);
      this.afterTabs(cx);
      if (message !== null && message !== undefined) this.say(message, cx);
      return;
    }
    this.persistSoon(cx);
    cx.notify();
  }

  onEditorSize(size) {
    this.editorSize = size;
  }

  footerHintList() {
    if (this.surface === "palette") return hintsOf(PALETTE_MODULE);
    if (this.surface === "view")
      return footerEntries({ own: hintsOf(VIEW_MODULES[this.view]), tabCount: 0 });
    const key = this.tabs.activeKey();
    let own = [];
    if (key !== null) own = hintsOf(panelModule(this.tabs.request(key)));
    return footerEntries({ own, tabCount: this.tabs.focusedGroup().tabs.length });
  }

  scmCount() {
    return changeTotals(this.store.repos()).files;
  }

  renderControls(t, f) {
    const dir = this.config.pokecodeDir;
    return [
      controlButton(
        t,
        { id: "close", glyph: glyphUrl(dir, "cross"), onPress: () => this.hide() },
        f
      ),
    ];
  }

  renderRail(t, f) {
    return h_flex()
      .id("rail")
      .h(RAIL_HEIGHT)
      .w_full()
      .flex_none()
      .items_center()
      .gap(4)
      .px(6)
      .border_b(1)
      .border_color(t.hairline)
      .children(this.railButtons(t, f))
      .child(div().flex_1())
      .child(
        sidebarToggle(t, this.config.pokecodeDir, {
          collapsed: false,
          onPress: (_event, cx) => {
            this.handle.focus();
            this.setCollapsed(true, cx);
          },
        })
      );
  }

  railButtons(t, f) {
    return VIEWS.map((view) =>
      railButton(t, f, {
        id: view,
        icon: iconUrl(VIEW_META[view].icon),
        selected: this.view === view,
        badge: this.scmBadge(view),
        onPress: (_event, cx) => this.chooseView(view, cx),
      })
    );
  }

  scmBadge(view) {
    if (view !== "scm") return 0;
    return this.scmCount();
  }

  renderSideRail(t, f) {
    const dir = this.config.pokecodeDir;
    return v_flex()
      .id("side-rail")
      .w_full()
      .flex_1()
      .items_center()
      .py(6)
      .gap(4)
      .children(this.railButtons(t, f))
      .child(div().flex_1())
      .child(
        sidebarToggle(t, dir, {
          collapsed: true,
          onPress: (_event, cx) => {
            this.handle.focus();
            this.setCollapsed(false, cx);
          },
        })
      );
  }

  renderViewHost(t, f, narrow) {
    const host = v_flex().id("view-host").h_full().overflow_hidden();
    if (narrow) host.flex_1().w_full();
    if (!narrow) host.w(this.shownViewWidth()).flex_none();
    host.on_mouse_down("left", (_event, cx) => {
      if (!this.collapsed) this.focusSurface("view", cx);
    });
    if (this.collapsed) return host.child(this.renderSideRail(t, f));
    return host
      .child(this.renderRail(t, f))
      .child(
        v_flex().flex_1().w_full().overflow_hidden().child(this.viewEntities.get(this.view).entity)
      );
  }

  tabTone(request) {
    const path = filePathOf(request);
    if (path === null) return null;
    const repos = this.store.repos();
    const sources = markSources(repos);
    if (!sameSources(sources, this.tabMarks.sources))
      this.tabMarks = { sources, marks: decorate(repos) };
    if (isIgnored(this.tabMarks.marks, path)) return null;
    return toneOf(markFor(this.tabMarks.marks, path, false));
  }

  tabModel(key, group, index) {
    const request = this.tabs.request(key);
    return {
      key,
      name: tabTitle(request),
      icon: iconUrl(tabIconId(request)),
      active: key === activeOf(group),
      preview: this.tabs.isPreview(key),
      dirty: this.tabs.isDirty(key),
      problems: this.problems.countsFor(request),
      tone: this.tabTone(request),
      onPress: (event, cx) => this.pressTab(key, event, cx),
      onMenu: (event, cx) => this.openMenu(key, index, event, cx),
      onClose: (_event, cx) => this.closeTab(key, cx),
    };
  }

  renderTabBar(t, f, group, index) {
    const dir = this.config.pokecodeDir;
    return h_flex()
      .id(`tabbar-${group.id}`)
      .h(TAB_BAR_HEIGHT)
      .w_full()
      .flex_none()
      .items_center()
      .gap(4)
      .px(6)
      .overflow_x_scroll()
      .bg(t.band)
      .border_b(1)
      .border_color(t.hairline)
      .children(group.tabs.map((key) => tabChip(t, f, this.tabModel(key, group, index), dir)));
  }

  renderGone(t, f, request) {
    const card = { title: "This file no longer exists", path: request.path ?? "" };
    if (request.rev !== undefined) {
      card.action = {
        id: "last-version",
        label: "Show last version",
        onPress: (_event, cx) =>
          this.open(
            {
              kind: "diff",
              path: request.path,
              repoId: request.repoId,
              side: "commit",
              rev: request.rev,
            },
            cx
          ),
      };
    }
    return goneCard(t, f, card);
  }

  renderContent(t, f, key) {
    if (key === null) return emptyText(t, f, EMPTY_GROUP_TEXT);
    const record = this.panels.get(key);
    if (record === undefined) return emptyText(t, f, EMPTY_GROUP_TEXT);
    if (record.entity !== null) return record.entity;
    return this.renderGone(t, f, this.tabs.request(key));
  }

  sizeGroup(element, index) {
    const { dir, groups, sizes } = this.tabs.state;
    const share = element.flex_grow(sizes[index] ?? 1 / groups.length).flex_shrink(1);
    if (dir === "column") return share.flex_basis(0).w_full();
    return share.flex_basis(0).h_full();
  }

  renderGroup(t, f, group, index) {
    const column = v_flex().id(`group-${group.id}`).relative().overflow_hidden();
    return this.sizeGroup(column, index)
      .on_mouse_down("left", (_event, cx) => this.focusGroupAt(index, cx))
      .child(this.renderTabBar(t, f, group, index))
      .child(
        v_flex()
          .flex_1()
          .w_full()
          .overflow_hidden()
          .child(this.renderContent(t, f, activeOf(group)))
      );
  }

  renderEditorArea(t, f) {
    const state = this.tabs.state;
    const row = state.dir !== "column";
    let layout = v_flex();
    if (row) layout = h_flex();
    layout.size_full();
    state.groups.forEach((group, index) => {
      if (index > 0)
        layout.child(
          divider(t, `group-divider-${index}`, row, (event) =>
            this.startGroupDrag(index - 1, event)
          )
        );
      layout.child(this.renderGroup(t, f, group, index));
    });
    const area = glassSurface(t, "glassChat")
      .id("editor-area")
      .relative()
      .flex_1()
      .h_full()
      .overflow_hidden()
      .on_size_change((size) => this.onEditorSize(size))
      .child(layout);
    return this.renderOverlays(area, t, f);
  }

  renderOverlays(area, t, f) {
    const drag = this.drag;
    if (drag?.kind === "tab" && drag.zone) {
      const rect = dropRect(drag.zone, drag.rects, TAB_BAR_HEIGHT, EDGE_ZONE);
      if (rect !== null) area.child(dropHighlight(t, rect));
    }
    if (drag?.kind === "tab") {
      const model = this.tabModel(drag.key, this.tabs.focusedGroup(), 0);
      area.child(ghostChip(t, f, model, drag.point));
    }
    if (this.palette !== null)
      area.child(
        div()
          .absolute()
          .top(TAB_BAR_HEIGHT + 8)
          .left(0)
          .right(0)
          .flex()
          .justify_center()
          .child(this.palette)
      );
    return area;
  }

  renderMenu(t, f) {
    return menuLayer({
      id: TAB_MENU_ID,
      at: this.menu.point,
      content: popoverMenu(
        t,
        f,
        this.menuItems(),
        (cx) => this.dismissMenu(cx),
        paintOf(this.props.look ?? undefined)
      ),
    });
  }

  renderGuard(t, f) {
    const handlers = {
      onChoose: (choice, cx) => this.resolveGuard(choice, cx),
      onHover: (index, cx) => this.hoverGuard(index, cx),
    };
    const width = boxWidth(this.size?.width);
    return confirmBox(
      t,
      f,
      this.guard.spec,
      this.guard.state,
      handlers,
      this.config.pokecodeDir,
      width,
      paintOf(this.props.look ?? undefined)
    );
  }

  renderBody(t, f) {
    const body = h_flex().id("bench-body").flex_1().w_full().overflow_hidden();
    const narrow = this.narrow();
    if (this.viewShown()) body.child(this.renderViewHost(t, f, narrow));
    if (!narrow && !this.collapsed)
      body.child(divider(t, "view-divider", true, (event, cx) => this.startViewDrag(event, cx)));
    if (this.editorShown()) body.child(this.renderEditorArea(t, f));
    return body;
  }

  keyed(root) {
    return Object.values(BENCH_CHORDS).reduce(
      (el, key) => el.on_action(benchAction(key), () => this.props.handlers?.key?.(key)),
      root
    );
  }

  renderPanel(t, f) {
    const title = `Workbench · ${VIEW_META[this.view].title}`;
    const band = headerBand(t, title, VIEW_HINTS, this.renderControls(t, f), f, DOCK_RADIUS);
    const root = this.keyed(v_flex().id("bench").key_context(BENCH_CONTEXT))
      .size_full()
      .relative()
      .overflow_hidden()
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.onKey(event, cx))
      .on_mouse_move((event, cx) => this.onMove(event, cx))
      .on_mouse_up("left", (_event, cx) => this.onRelease(cx))
      .child(band)
      .child(this.renderBody(t, f))
      .child(
        footerHints(t, this.footerHintList(), f, this.notice, DOCK_RADIUS, this.size?.width ?? null)
      );
    if (this.guard !== null && this.guard.waiting === null) root.child(this.renderGuard(t, f));
    return root;
  }

  render(_cx) {
    const {
      rect,
      look,
      open = false,
      parked = false,
      blur = null,
      world = null,
      zoom = 1,
      inner,
    } = this.props;
    const paint = paintOf(look ?? undefined);
    if (!rect || !paint) return div();
    if (parked) return dockSurface({ rect, open, paint, content: div() });
    const t = this.look.tokens();
    this.watchLook(t, this.look.themeKey());
    const f = this.typefaces();
    const surface = dockSurface({
      rect,
      open,
      paint,
      blur,
      world,
      zoom,
      inner,
      content: this.renderPanel(t, f),
    });
    return this.withMenus(surface, t, f);
  }

  withMenus(surface, t, f) {
    if (this.menu !== null) surface.child(this.renderMenu(t, f));
    if (this.refMenu !== null) surface.child(this.renderRefMenu(t, f));
    return surface;
  }
}
