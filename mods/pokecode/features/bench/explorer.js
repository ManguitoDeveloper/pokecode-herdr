import { View, div, image } from "gpui-kit";
import { Scrollbar, h_flex, v_flex } from "gpui-base";
import { appHome, checking, readTextFile, settings } from "herdr";
import { exec, watchFolder } from "../../shared/lib/io/commands.js";
import { MOTION } from "../../shared/theme/tokens.js";
import { pulsing } from "../../shared/ui/pulse.js";
import { safely } from "../../shared/lib/io/safely.js";
import { fileRef, refsOf } from "./refs.js";
import {
  basename,
  dirname,
  editorArgv,
  editorFallbackArgv,
  parseObject,
  viewKindFor,
} from "./benchmodel.js";
import { readBenchText } from "./benchsettings.js";
import { cursor, disclosure, emptyText, pressed, typed } from "./chrome.js";
import { isMenuKey } from "./contextmenu.js";
import iconMap from "./iconmap.js";
import { iconPath, pickIcon } from "./iconpick.js";
import { revealArgv } from "./media.js";
import { applyKey, counterText, initialState, typeInto } from "./palettemodel.js";
import { problemMarks, problemOf } from "./problems.js";
import { SCM_DEFAULTS, isIgnoredPath } from "./repostore.js";
import { Wake } from "./wake.js";
import { rootedConfig, spaceRootOf } from "./workroot.js";
import {
  TREE,
  arrowLeft,
  buildRows,
  chevronHit,
  decorate,
  depthOf,
  extraItems,
  filterRows,
  isBinaryName,
  isIgnored,
  listFolder,
  markFor,
  markSources,
  markStyle,
  navigate,
  openRequest,
  parseExpanded,
  relativePath,
  rowAtPress,
  rowTooltip,
  runOk,
  scrollbarHit,
  sameSources,
  serializeExpanded,
  settingsOf,
} from "./fsutil.js";
import { followLifecycle } from "./lifecycle.js";
import { createRowScroll, isPlain, releaseRowScroll, revealRow, rowList } from "./rowlist.js";
import {
  clickSelect,
  emptySelection,
  extendTo,
  focusOnly,
  inOrder,
  isKeyed,
  pressSelect,
  prune,
  secondarySelect,
  selectAll,
  single,
  withFocus,
} from "./selection.js";

export const HINTS = [
  { keys: "↑ ↓", label: "Move" },
  { keys: "← →", label: "Fold" },
  { keys: "⏎", label: "Open" },
  { keys: "a", label: "Attach" },
  { keys: "r", label: "Refresh" },
  { keys: "⌘F", label: "Filter" },
];

export const ROW_HEIGHT = 26;
export const TOOLBAR_HEIGHT = 30;
export const REFRESH_GAP_MS = 3000;
export const WATCH_DEBOUNCE_MS = 400;
export const WATCH_MAX_WAIT_MS = 2400;
export const POLL_MS = 5000;
export const POLL_IDLE_LIMIT = 3;
export const WATCH_REARMS = 2;
export const STORAGE_KEY = "pokecode.explorer.expanded";

const PAD = TREE.pad;
const INDENT = TREE.indent;
const GAP = TREE.gap;
const CURSOR_SLOT = TREE.cursor;
const ICON = 16;
const NOTE_INSET = CURSOR_SLOT + GAP + TREE.arrow + GAP + ICON + GAP;
const DIM_OPACITY = 0.5;
const LETTER_SIZE = 11.5;
const DOT_SIZE = 6;
const GUIDE_WIDTH = 1;
const FILTER_HEIGHT = 34;
const CARET_FADE = {
  from: MOTION.caretFade.from,
  to: MOTION.caretFade.to,
  period: MOTION.caretFade.periodMs,
};

const EXTRA_RUNNERS = {
  view: (view, row) => view.openRow(row, { preview: false }),
  side: (view, row) => view.openRow(row, { preview: false, split: "right" }),
  toggle: (view, row, cx) => view.toggle(row.path, cx),
  editor: (view, row, cx) => view.launchEditor(row.path, cx),
};

const EXTEND_KEYS = {
  "shift-up": "up",
  "shift-down": "down",
  "shift-home": "home",
  "shift-end": "end",
};

const COMMANDS = {
  expand: (view, path, cx) => view.expand(path, cx),
  collapse: (view, path, cx) => view.collapse(path, cx),
  toggle: (view, path, cx) => view.toggle(path, cx),
  open: (view, path) => view.openRow(view.index.get(`file:${path}`), { preview: false }),
};

async function loadConfig() {
  return parseObject(await readBenchText(readTextFile, appHome()));
}

function disclosureOf(row) {
  if (row.kind !== "folder") return "none";
  if (row.open) return "open";
  return "closed";
}

function isSelectable(row) {
  return row !== undefined && (row.kind === "folder" || row.kind === "file");
}

function pressZoom() {
  try {
    const zoom = Number(settings()?.zoom);
    if (zoom > 0) return zoom;
  } catch {
    return 1;
  }
  return 1;
}

export default class Explorer extends View {
  init(props, cx) {
    this.host = props.host;
    this.focused = props.focused === true;
    this.shown = props.visible !== false;
    this.active = props.active ?? null;
    this.seenCommand = props.command?.seq ?? 0;
    this.pendingReveal = null;
    this.ready = false;
    if (props.command?.name === "reveal") this.pendingReveal = props.command;
    this.revealing = null;
    this.stale = false;
    this.handle = cx.focus_handle();
    this.scroll = createRowScroll();
    this.root = null;
    this.spaceRoot = spaceRootOf(props.root);
    this.baseConfig = null;
    this.loaded = false;
    this.limits = settingsOf(null).limits;
    this.dimmed = new Set();
    this.entries = new Map();
    this.expanded = new Set();
    this.allRows = [];
    this.rows = [];
    this.matches = [];
    this.filter = null;
    this.index = new Map();
    this.focusKey = null;
    this.selection = emptySelection();
    this.notice = null;
    this.fatal = null;
    this.lastDown = null;
    this.keyedPress = null;
    this.clicks = 1;
    this.marks = decorate([]);
    this.sources = [];
    this.problemMarks = problemMarks([]);
    this.problemsOff = null;
    this.problemsDirty = false;
    this.reloading = false;
    this.again = false;
    this.refreshedAt = 0;
    this.unsubscribe = null;
    this.watch = null;
    this.polling = null;
    this.rearms = 0;
    this.ignoredPaths = SCM_DEFAULTS.ignoredPaths;
    this.pendingDirs = new Set();
    this.settling = false;
    this.firstEvent = 0;
    this.lastEvent = 0;
    this.wake = new Wake();
    if (checking()) return;
    this.unsubscribe = this.host.store.subscribe?.(this, cx);
    if (this.shown) this.watchProblems();
    this.wake.start(cx);
    cx.spawn((cx) => this.start(cx));
  }

  update(props) {
    const was = this.focused;
    this.host = props.host;
    this.focused = props.focused === true;
    if (this.focused && !was) this.handle.focus();
    followLifecycle(this, props);
    this.reroot(props.root);
    this.trackActive(props.active ?? null);
    this.runCommand(props.command);
  }

  runCommand(command) {
    if (command === null || command === undefined || command.seq === this.seenCommand) return;
    this.seenCommand = command.seq;
    if (command.name === "find") this.openFilter(this.wake);
    if (command.name !== "reveal") return;
    if (!this.ready) {
      this.pendingReveal = command;
      return;
    }
    this.wake.spawn((cx) => this.revealPath(command, cx));
  }

  watchProblems() {
    const service = this.host.problems;
    if (this.problemsOff !== null || service === undefined || checking()) return;
    this.problemsOff = service.subscribe(() => this.problemsChanged());
    this.problemsDirty = true;
  }

  unwatchProblems() {
    this.problemsOff?.();
    this.problemsOff = null;
  }

  problemsChanged() {
    this.problemsDirty = true;
    this.wake.notify();
  }

  syncProblems() {
    if (this.problemsOff === null || !this.problemsDirty) return;
    this.problemsDirty = false;
    this.problemMarks = problemMarks(this.host.problems.entries());
  }

  trackActive(path) {
    if (path === this.active) return;
    this.active = path;
    if (path === null) return;
    this.wake.spawn((cx) => this.revealActive(path, cx));
  }

  async revealActive(path, cx) {
    if (this.root === null) return;
    const relative = relativePath(this.root, path);
    if (relative === null) return;
    const folders = relative.split("/").slice(0, -1);
    if (folders.some((name) => this.dimmed.has(name))) return;
    if (!(await this.expandChain(folders, cx, () => this.active === path))) return;
    this.selectKey(`file:${path}`, cx);
  }

  async expandChain(folders, cx, wanted) {
    let dir = this.root;
    for (const name of folders) {
      dir = `${dir}/${name}`;
      if (this.expanded.has(dir)) continue;
      this.expanded.add(dir);
      this.persist();
      await this.listInto(dir, cx);
      if (!wanted()) return false;
    }
    return true;
  }

  selectKey(key, cx) {
    if (!this.index.has(key)) return false;
    this.focusKey = key;
    this.selection = single(key);
    this.reveal();
    cx.notify();
    return true;
  }

  async revealPath({ path, folder, line }, cx) {
    if (this.root === null) return;
    const relative = relativePath(this.root, path);
    if (relative === null || relative === "") return;
    if (this.filter !== null) this.closeFilter(false, cx);
    const names = relative.split("/");
    const token = {};
    this.revealing = token;
    let parents = names;
    if (!folder) parents = names.slice(0, -1);
    if (!(await this.expandChain(parents, cx, () => this.revealing === token))) return;
    const found = this.selectKey(`${folder ? "folder" : "file"}:${path}`, cx);
    if (folder) return;
    if (found) this.openRow(this.index.get(`file:${path}`), { preview: true, line });
    if (!found) this.openFile(path, { preview: true, line });
  }

  async close(_cx) {
    this.stopWatching();
    this.unwatchProblems();
    this.unsubscribe?.();
    this.wake.stop();
    releaseRowScroll(this.scroll);
  }

  setVisible(visible) {
    const shown = visible === true;
    if (shown === this.shown) return;
    this.shown = shown;
    if (!shown) {
      this.stale = true;
      this.stopWatching();
      this.unwatchProblems();
      return;
    }
    this.startWatching();
    this.watchProblems();
    if (!this.stale) return;
    this.stale = false;
    this.wake.spawn((cx) => this.refresh(cx));
  }

  startWatching() {
    if (
      !this.shown ||
      this.root === null ||
      this.watch !== null ||
      this.polling !== null ||
      checking()
    )
      return;
    let handle = null;
    try {
      handle = watchFolder(this.root);
    } catch {
      this.startPolling();
      return;
    }
    const watch = { handle };
    this.watch = watch;
    this.wake.spawn((cx) => this.follow(watch, cx));
  }

  async follow(watch, cx) {
    try {
      while (this.watch === watch) {
        const paths = await watch.handle.catch(() => []);
        if (this.watch !== watch) return;
        if (paths.length === 0) break;
        this.rearms = 0;
        this.collect(paths, cx);
        watch.handle = watchFolder(this.root);
      }
    } catch {
      if (this.watch !== watch) return;
    }
    if (this.watch !== watch) return;
    this.watch = null;
    if (this.rearms < WATCH_REARMS) {
      this.rearms += 1;
      this.startWatching();
      return;
    }
    this.startPolling();
  }

  stopWatching() {
    const watch = this.watch;
    this.watch = null;
    this.polling = null;
    this.pendingDirs.clear();
    watch?.handle.cancel();
  }

  startPolling() {
    if (!this.shown || this.polling !== null) return;
    const polling = {};
    this.polling = polling;
    this.wake.spawn(async (cx) => {
      let idle = 0;
      while (this.polling === polling) {
        await cx.sleep(POLL_MS);
        if (this.polling !== polling) return;
        const before = this.signature();
        await safely("explorer", () => this.refresh(cx));
        if (this.polling !== polling) return;
        if (this.signature() === before) idle += 1;
        else idle = 0;
        if (idle >= POLL_IDLE_LIMIT) {
          this.polling = null;
          this.rearms = 0;
          this.startWatching();
          return;
        }
      }
    });
  }

  signature() {
    const lines = [];
    for (const [dir, listing] of this.entries) {
      lines.push(
        `${dir}:${listing.entries.map((entry) => `${entry.dir ? "/" : ""}${entry.name}`).join("|")}`
      );
    }
    return lines.sort().join("\n");
  }

  isQuiet(path) {
    const rel = relativePath(this.root, path);
    if (rel === null) return true;
    if (rel.split("/").some((part) => this.dimmed.has(part))) return true;
    return isIgnoredPath(path, this.ignoredPaths);
  }

  collect(paths, cx) {
    for (const path of paths) {
      if (relativePath(this.root, path) === "") {
        for (const dir of this.entries.keys()) this.pendingDirs.add(dir);
        continue;
      }
      const dir = dirname(path);
      if (this.entries.has(dir) && !this.isQuiet(path)) this.pendingDirs.add(dir);
    }
    if (this.pendingDirs.size === 0) return;
    this.lastEvent = Date.now();
    if (this.settling) return;
    this.firstEvent = this.lastEvent;
    this.settling = true;
    cx.spawn((cx) => this.settle(cx));
  }

  async settle(cx) {
    for (;;) {
      const now = Date.now();
      const wait = Math.min(
        this.lastEvent + WATCH_DEBOUNCE_MS - now,
        this.firstEvent + WATCH_MAX_WAIT_MS - now
      );
      if (wait <= 0) break;
      await cx.sleep(wait);
    }
    const dirs = [...this.pendingDirs];
    this.pendingDirs.clear();
    this.settling = false;
    if (this.watch === null) return;
    for (const dir of dirs) {
      if (dir === this.root || this.expanded.has(dir)) await this.listInto(dir, cx);
    }
    this.dropGone();
    this.rebuild();
    cx.notify();
  }

  storeChanged(cx) {
    if (!this.shown) {
      this.stale = true;
      return;
    }
    if (this.root === null || Date.now() - this.refreshedAt < REFRESH_GAP_MS) return;
    cx.spawn((cx) => this.refresh(cx));
  }

  async start(cx) {
    let config = this.host.config;
    if (settingsOf(config).root === null) config = await loadConfig();
    this.baseConfig = config;
    this.loaded = true;
    if (!this.configure(config)) {
      cx.notify();
      return;
    }
    try {
      await this.refresh(cx);
      this.startWatching();
      if (this.active !== null) await this.revealActive(this.active, cx);
    } finally {
      this.ready = true;
    }
    const pending = this.pendingReveal;
    this.pendingReveal = null;
    if (pending !== null) await this.revealPath(pending, cx);
  }

  reroot(root) {
    const next = spaceRootOf(root);
    if (next === this.spaceRoot) return;
    this.spaceRoot = next;
    if (!this.loaded) return;
    this.stopWatching();
    this.entries = new Map();
    this.filter = null;
    this.focusKey = null;
    this.selection = emptySelection();
    this.notice = null;
    this.pendingReveal = null;
    this.revealing = null;
    if (this.configure(this.baseConfig)) {
      this.startWatching();
      this.wake.spawn((cx) => this.refresh(cx));
      return;
    }
    this.wake.notify();
  }

  configure(base) {
    const config = rootedConfig(base, this.spaceRoot);
    const limits = settingsOf(config);
    if (limits.root === null) {
      this.fatal = "No folder set: add workspaceRoot to .pokecode-bench.json";
      this.root = null;
      return false;
    }
    this.fatal = null;
    this.root = limits.root;
    this.limits = limits.limits;
    this.dimmed = limits.dimmed;
    this.ignoredPaths = config?.scm?.ignoredPaths ?? SCM_DEFAULTS.ignoredPaths;
    this.expanded = parseExpanded(
      this.root,
      localStorage.getItem(this.storageKey()) ?? "[]",
      this.dimmed
    );
    this.rebuild();
    return true;
  }

  storageKey() {
    return `${STORAGE_KEY}:${this.root}`;
  }

  persist() {
    localStorage.setItem(this.storageKey(), serializeExpanded(this.root, this.expanded));
  }

  async refresh(cx) {
    if (this.root === null) return;
    if (this.reloading) {
      this.again = true;
      return;
    }
    this.reloading = true;
    try {
      do {
        this.again = false;
        await this.relist(cx);
      } while (this.again);
    } finally {
      this.reloading = false;
      this.refreshedAt = Date.now();
    }
  }

  refreshAll(cx) {
    cx.spawn(async (cx) => {
      const marks = Promise.resolve(this.host.store.refresh?.()).catch(() => null);
      await this.refresh(cx);
      await marks;
    });
  }

  async relist(cx) {
    const dirs = [...this.expanded].sort((a, b) => depthOf(this.root, a) - depthOf(this.root, b));
    await this.listInto(this.root, cx);
    for (const dir of dirs) {
      if (!this.expanded.has(dir)) continue;
      if (this.isGone(dir)) {
        this.expanded.delete(dir);
        continue;
      }
      await this.listInto(dir, cx);
    }
    this.prune();
    this.persist();
    this.rebuild();
    cx.notify();
  }

  dropGone() {
    for (const dir of [...this.expanded]) {
      if (this.isGone(dir)) this.expanded.delete(dir);
    }
    this.prune();
    this.persist();
  }

  isGone(dir) {
    const parent = this.entries.get(dirname(dir));
    if (parent === undefined || parent.error || parent.truncated) return false;
    return !parent.entries.some((entry) => entry.dir && entry.name === basename(dir));
  }

  prune() {
    for (const dir of [...this.entries.keys()]) {
      if (dir !== this.root && !this.expanded.has(dir)) this.entries.delete(dir);
    }
  }

  used(except) {
    let total = 0;
    for (const [dir, listing] of this.entries) {
      if (dir !== except) total += listing.entries.length;
    }
    return total;
  }

  async listInto(dir, cx) {
    const budget = Math.max(0, this.limits.total - this.used(dir));
    const listing = await listFolder(exec, dir, { perFolder: this.limits.perFolder, budget });
    if (dir !== this.root && !this.expanded.has(dir)) return;
    this.entries.set(dir, listing);
    this.rebuild();
    cx.notify();
  }

  rebuild() {
    this.allRows = buildRows({
      root: this.root,
      entries: this.entries,
      expanded: this.expanded,
      dimmed: this.dimmed,
    });
    this.applyFilter();
    this.index = new Map(this.rows.map((row) => [row.key, row]));
    if (this.focusKey !== null && !this.index.has(this.focusKey)) this.focusKey = null;
    this.selection = prune(this.selection, this.rows);
  }

  applyFilter() {
    if (this.filter === null) {
      this.rows = this.allRows;
      this.matches = [];
      return;
    }
    const found = filterRows(this.allRows, this.filter.query);
    this.rows = found.rows;
    this.matches = found.matches;
  }

  openFilter(cx) {
    if (this.filter !== null) return;
    this.filter = { ...initialState(), prior: this.focusKey };
    this.applyFilter();
    this.filter.at = Math.max(
      0,
      this.matches.findIndex((row) => row.key === this.focusKey)
    );
    this.handle.focus();
    cx.notify();
  }

  closeFilter(restore, cx) {
    const { prior } = this.filter;
    this.filter = null;
    this.rebuild();
    if (restore) {
      this.focusKey = null;
      if (this.index.has(prior)) this.focusKey = prior;
      this.selection = focusOnly(this.focusKey);
    }
    this.reveal();
    cx.notify();
  }

  filterAct(action, cx) {
    if (action === null) return;
    if (action.type === "close") this.closeFilter(true, cx);
    if (action.type === "open") this.openMatch(cx);
    if (action.type === "paste")
      this.filter = { ...this.filter, ...typeInto(this.filter, cx.read_from_clipboard() ?? "") };
  }

  openMatch(cx) {
    const row = this.matches[this.filter.at];
    this.closeFilter(false, cx);
    if (row === undefined) return;
    this.focusKey = row.key;
    this.selection = single(row.key);
    this.openRow(row, { preview: false });
    this.reveal();
  }

  syncFilterFocus() {
    const row = this.matches[this.filter.at];
    this.focusKey = null;
    if (row !== undefined) this.focusKey = row.key;
    this.selection = focusOnly(this.focusKey);
    this.reveal();
  }

  onFilterKey(event, cx) {
    const outcome = applyKey(this.filter, event, this.matches.length);
    if (!outcome.handled) return;
    cx.stop_propagation();
    const before = this.filter.query;
    this.filter = { ...this.filter, ...outcome.state };
    this.filterAct(outcome.action, cx);
    if (this.filter === null) return;
    if (this.filter.query !== before) this.rebuild();
    this.syncFilterFocus();
    cx.notify();
  }

  expand(path, cx) {
    if (this.expanded.has(path)) return;
    this.expanded.add(path);
    this.persist();
    this.rebuild();
    cx.spawn((cx) => this.listInto(path, cx));
  }

  async expandSubtree(path, cx) {
    if (this.root === null) return;
    let level = [path];
    while (level.length > 0) {
      const next = [];
      for (const dir of level) {
        if (this.used() >= this.limits.total) return this.stopSubtree(cx);
        this.expanded.add(dir);
        this.persist();
        await this.listInto(dir, cx);
        const listing = this.entries.get(dir);
        if (!this.expanded.has(path) || listing === undefined) return;
        if (listing.byTotal) return this.stopSubtree(cx);
        for (const entry of listing.entries) {
          if (entry.dir && !this.dimmed.has(entry.name)) next.push(`${dir}/${entry.name}`);
        }
      }
      level = next;
    }
  }

  stopSubtree(cx) {
    this.notice = {
      text: `Stopped at ${this.limits.total.toLocaleString("en-US")} entries, open the rest one folder at a time`,
      path: null,
    };
    cx.notify();
  }

  pressArrow(path, deep, cx) {
    if (deep && !this.expanded.has(path)) {
      this.notice = null;
      cx.spawn((cx) => this.expandSubtree(path, cx));
      return;
    }
    this.toggle(path, cx);
  }

  collapse(path, cx) {
    const inside = [...this.expanded].filter((dir) => dir === path || dir.startsWith(`${path}/`));
    for (const dir of inside) {
      this.expanded.delete(dir);
      if (dir !== path) this.entries.delete(dir);
    }
    this.persist();
    this.rebuild();
    cx.notify();
  }

  toggle(path, cx) {
    if (this.expanded.has(path)) {
      this.collapse(path, cx);
      return;
    }
    this.expand(path, cx);
  }

  collapseAll(cx) {
    this.expanded = new Set();
    this.prune();
    this.persist();
    this.rebuild();
    cx.notify();
  }

  repoOf(path) {
    return this.host.store.repoOf(path);
  }

  relativeTo(path) {
    const base = this.repoOf(path)?.root ?? this.root;
    return relativePath(base, path) ?? path;
  }

  openRow(row, options) {
    if (row === undefined || row.kind !== "file") return;
    if (isBinaryName(row.name)) {
      this.notice = { text: `${row.name} is a binary file`, path: row.path };
      return;
    }
    this.notice = null;
    this.openFile(row.path, options);
  }

  openFile(path, options) {
    const repoId = this.repoOf(path)?.id ?? null;
    this.host.open(openRequest(path, viewKindFor(path, this.host.config), { repoId, ...options }));
  }

  launch(argvs, cx) {
    cx.spawn(async (cx) => {
      let done = false;
      for (const argv of argvs) {
        if (argv !== null && !done) done = await runOk(exec, argv);
      }
      if (!done) this.notice = { text: "Could not open that file", path: null };
      cx.notify();
    });
  }

  launchEditor(path, cx) {
    this.launch(
      [editorArgv(this.host.config, path), editorFallbackArgv(this.host.config, path)],
      cx
    );
  }

  reveal() {
    const at = this.rows.findIndex((row) => row.key === this.focusKey);
    if (at >= 0) revealRow(this.scroll, at, this.rows.length);
  }

  refFor(row) {
    return fileRef({
      path: row.path,
      folder: row.kind === "folder",
      relative: this.relativeTo(row.path),
    });
  }

  selectedRows() {
    return inOrder(this.selection, this.rows, isSelectable);
  }

  selectedRefs() {
    return refsOf(this.selectedRows().map((row) => this.refFor(row)));
  }

  extrasFor(rows) {
    if (rows.length !== 1) return [];
    const row = rows[0];
    return extraItems(row).map((item) => ({
      ...item,
      run: (cx) => EXTRA_RUNNERS[item.id](this, row, cx),
    }));
  }

  openMenu(event, cx) {
    const rows = this.selectedRows();
    const refs = refsOf(rows.map((row) => this.refFor(row)));
    if (refs.length === 0) return;
    this.host.refs.menu(refs, event, {
      extras: this.extrasFor(rows),
      restore: () => this.handle.focus(),
    });
    cx.notify();
  }

  attachSelected(cx) {
    const refs = this.selectedRefs();
    if (refs.length > 0) this.host.refs.attach(refs, cx);
  }

  pick(key, cx) {
    const row = this.index.get(key);
    if (!isSelectable(row)) return;
    this.focusKey = key;
    this.selection = single(key);
    if (row.kind === "folder" && this.clicks < 2) this.toggle(row.path, cx);
    if (row.kind === "file") this.openRow(row, { preview: this.clicks < 2 });
    cx.notify();
  }

  onPress(event, cx) {
    cx.stop_propagation();
    this.lastDown = event;
    this.keyedPress = null;
    this.clicks = event.click_count ?? 1;
    this.handle.focus();
  }

  onBodyPress(event, cx) {
    this.onPress(event, cx);
    if (isPlain(this.rows.length)) return;
    if (scrollbarHit(event.local_position?.x, event.bounds?.width, pressZoom())) return;
    const row = this.rowUnder(event);
    if (isSelectable(row)) this.armRow(row, event, cx);
  }

  rowUnder(event) {
    const { virtual } = this.scroll;
    if (!(virtual.viewport_size().height > 0)) return undefined;
    const index = rowAtPress(
      event.local_position?.y,
      virtual.offset().y,
      pressZoom(),
      ROW_HEIGHT,
      this.rows.length
    );
    if (index === null) return undefined;
    return this.rows[index];
  }

  onRowPress(row, event, cx) {
    if (!isSelectable(row)) return;
    this.onPress(event, cx);
    this.armRow(row, event, cx);
  }

  armRow(row, event, cx) {
    if (this.arrowPressed(row)) return;
    this.selection = pressSelect(this.selection, this.rows, row.key, event.modifiers, isSelectable);
    if (isKeyed(event.modifiers)) this.keyedPress = row.key;
    this.focusKey = row.key;
    if (this.selection.keys.has(row.key)) this.host.refs.press(this.selectedRefs(), event);
    cx.notify();
  }

  arrowPressed(row) {
    return (
      row.kind === "folder" && chevronHit(row.depth, this.lastDown?.local_position?.x, pressZoom())
    );
  }

  onRowClick(row, event, cx) {
    if (!isSelectable(row) || this.host.refs.dragged()) return;
    if (this.arrowPressed(row)) {
      this.keyedPress = null;
      this.pressArrow(row.path, event.modifiers?.alt === true, cx);
      return;
    }
    const modifiers = event.modifiers ?? {};
    if (isKeyed(modifiers)) {
      if (this.keyedPress !== row.key)
        this.selection = clickSelect(this.selection, this.rows, row.key, modifiers, isSelectable);
      this.keyedPress = null;
      this.focusKey = row.key;
      cx.notify();
      return;
    }
    this.pick(row.key, cx);
  }

  onRowSecondary(row, event, cx) {
    cx.stop_propagation();
    this.handle.focus();
    if (!isSelectable(row)) return;
    this.selection = secondarySelect(this.selection, row.key);
    this.focusKey = row.key;
    this.openMenu(event, cx);
  }

  onKey(event, cx) {
    if (this.filter !== null) {
      this.onFilterKey(event, cx);
      return;
    }
    const key = event.keystroke;
    if (isMenuKey(event)) {
      cx.stop_propagation();
      this.selection = withFocus(this.selection, this.focusKey);
      this.openMenu(undefined, cx);
      return;
    }
    if (key === "escape" && (this.notice !== null || this.selection.keys.size > 1)) {
      this.notice = null;
      this.selection = focusOnly(this.focusKey);
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (key === "r") {
      cx.stop_propagation();
      this.refreshAll(cx);
      return;
    }
    if (key === "cmd-a") {
      cx.stop_propagation();
      this.selection = selectAll(this.rows, isSelectable, this.focusKey);
      cx.notify();
      return;
    }
    if (key === "a") {
      cx.stop_propagation();
      this.selection = withFocus(this.selection, this.focusKey);
      this.attachSelected(cx);
      cx.notify();
      return;
    }
    const extend = EXTEND_KEYS[key];
    const move = navigate(this.rows, this.focusKey, extend ?? key);
    if (move === null) return;
    cx.stop_propagation();
    this.focusKey = move.focus;
    if (extend !== undefined)
      this.selection = extendTo(this.selection, this.rows, move.focus, isSelectable);
    if (extend === undefined && move.focus !== null) this.selection = single(move.focus);
    if (move.command !== null) COMMANDS[move.command.name](this, move.command.path, cx);
    this.reveal();
    cx.notify();
  }

  syncMarks() {
    const repos = this.host.store.repos();
    const sources = markSources(repos);
    if (sameSources(sources, this.sources)) return;
    this.sources = sources;
    this.marks = decorate(repos);
  }

  cursorSlot(focused, tokens) {
    const slot = div().w(CURSOR_SLOT).h(12).flex_none().mr(GAP);
    if (!focused) return slot;
    return slot.child(
      cursor(tokens, this.host.config.pokecodeDir, !this.host.look.reduceMotion() && this.focused)
    );
  }

  decoration(style, tokens, fonts) {
    const color = tokens[style.tone];
    if (style.dot)
      return div()
        .w(DOT_SIZE)
        .h(DOT_SIZE)
        .flex_none()
        .rounded(DOT_SIZE / 2)
        .bg(color);
    return typed(div(), fonts.mono, LETTER_SIZE, color).flex_none().child(style.letter);
  }

  problemBadge(problem, tokens, fonts) {
    return typed(div(), fonts.mono, LETTER_SIZE, tokens[problem.tone])
      .flex_none()
      .child(String(problem.count));
  }

  activeGuide() {
    const focus = this.index.get(this.focusKey);
    if (focus === undefined || focus.depth === 0) return null;
    return { level: focus.depth - 1, prefix: `${dirname(focus.path)}/` };
  }

  guides(row, tokens, active) {
    const lines = [];
    for (let level = 0; level < row.depth; level += 1) {
      const lit = active !== null && level === active.level && row.path.startsWith(active.prefix);
      const color = lit ? tokens.t3 : tokens.hairline;
      lines.push(
        div()
          .absolute()
          .top(0)
          .h_full()
          .w(GUIDE_WIDTH)
          .left(arrowLeft(level) + TREE.arrow / 2)
          .bg(color)
      );
    }
    return lines;
  }

  tooltipFor(row, ignored, letter) {
    const relative = relativePath(this.root, row.path) ?? row.name;
    return rowTooltip(
      row,
      { ignored, letter, groups: this.marks.groups.get(row.path) ?? [] },
      relative
    );
  }

  repoChips(info, tokens, fonts) {
    const chip = (text) =>
      typed(div(), fonts.mono, 10.5, tokens.t3)
        .flex_none()
        .px(5)
        .h(16)
        .flex()
        .items_center()
        .rounded(4)
        .bg(tokens.raise2)
        .child(text);
    return h_flex()
      .flex_none()
      .gap(4)
      .items_center()
      .when(info.branch !== null, (el) => el.child(chip(info.branch).max_w(110).truncate()))
      .when(info.readOnly, (el) => el.child(chip("⊘ read-only")));
  }

  noteRow(row, tokens, fonts) {
    let color = tokens.t3;
    if (row.kind === "error") color = tokens.red;
    return h_flex()
      .id(`explorer-note-${row.key}`)
      .h(ROW_HEIGHT)
      .w_full()
      .flex_none()
      .items_center()
      .pl(PAD + NOTE_INSET + row.depth * INDENT)
      .pr(8)
      .child(typed(div(), fonts.body, 12, color).flex_1().min_w(0).truncate().child(row.text));
  }

  fileRow(row, tokens, fonts, active) {
    const folder = row.kind === "folder";
    const focused = row.key === this.focusKey;
    const selected = this.selection.keys.has(row.key);
    const ignored = isIgnored(this.marks, row.path);
    let letter = null;
    if (!ignored) letter = markFor(this.marks, row.path, folder);
    let style = markStyle(letter, folder);
    let problem = null;
    if (!ignored) problem = problemOf(this.problemMarks, row.path, folder);
    if (problem !== null && folder)
      style = { letter: null, tone: problem.tone, nameTone: style.nameTone, dot: true };
    let nameColor = tokens[style.nameTone];
    if (problem !== null && !folder) nameColor = tokens[problem.tone];
    if (ignored) nameColor = tokens.t3;
    const info = this.marks.roots.get(row.path);
    const icon = iconPath(
      pickIcon(relativePath(this.root, row.path) ?? row.name, row.kind, row.open, iconMap),
      iconMap
    );
    return h_flex()
      .id(`explorer-row-${row.key}`)
      .h(ROW_HEIGHT)
      .w_full()
      .flex_none()
      .relative()
      .items_center()
      .pl(PAD)
      .pr(8)
      .cursor_pointer()
      .tooltip(this.tooltipFor(row, ignored, letter))
      .when(row.dimmed, (el) => el.opacity(DIM_OPACITY))
      .when(selected || focused, (el) => el.bg(tokens.selected))
      .when(!selected && !focused, (el) => el.hover((hover) => hover.bg(tokens.hover)))
      .when(selected || focused, (el) =>
        el.child(div().absolute().inset_0().rounded(6).border(1).border_color(tokens.selectedRing))
      )
      .children(this.guides(row, tokens, active))
      .child(this.cursorSlot(focused, tokens))
      .child(
        div()
          .w(row.depth * INDENT)
          .flex_none()
      )
      .child(disclosure(tokens, this.host.config.pokecodeDir, disclosureOf(row)))
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .items_center()
          .gap(GAP)
          .pl(GAP)
          .child(
            image(icon)
              .w(ICON)
              .h(ICON)
              .flex_none()
              .when(ignored, (el) => el.opacity(DIM_OPACITY))
          )
          .child(
            typed(div(), fonts.body, 12.5, nameColor).flex_1().min_w(0).truncate().child(row.name)
          )
          .when(folder && info !== undefined, (el) => el.child(this.repoChips(info, tokens, fonts)))
          .when(problem !== null && !folder, (el) =>
            el.child(this.problemBadge(problem, tokens, fonts))
          )
          .when(style.tone !== null, (el) => el.child(this.decoration(style, tokens, fonts)))
      );
  }

  rowView(row, tokens, fonts, active = null) {
    if (isSelectable(row)) return this.fileRow(row, tokens, fonts, active);
    return this.noteRow(row, tokens, fonts);
  }

  textChip(tokens, fonts, id, label, handler) {
    return h_flex()
      .id(`explorer-${id}`)
      .h(22)
      .px(8)
      .flex_none()
      .items_center()
      .rounded(6)
      .border(1)
      .border_color(tokens.hairline)
      .bg(tokens.raise)
      .cursor_pointer()
      .hover((style) => style.bg(tokens.hover))
      .on_mouse_down("left", pressed(handler))
      .child(typed(div(), fonts.small, 9, tokens.t2).whitespace_nowrap().child(label));
  }

  toolbar(tokens, fonts) {
    let title = "";
    if (this.root !== null) title = basename(this.root).toUpperCase();
    const count = this.selection.keys.size;
    return h_flex()
      .h(TOOLBAR_HEIGHT)
      .w_full()
      .flex_none()
      .items_center()
      .gap(6)
      .px(10)
      .border_b(1)
      .border_color(tokens.hairline)
      .child(typed(div(), fonts.body, 12, tokens.t2).flex_1().min_w(0).truncate().child(title))
      .when(count > 1, (el) =>
        el.child(
          typed(div(), fonts.mono, 10.5, tokens.t3)
            .flex_none()
            .whitespace_nowrap()
            .child(`${count} selected`)
        )
      )
      .child(
        this.textChip(tokens, fonts, "refresh", "Refresh", (_event, cx) => this.refreshAll(cx))
      )
      .child(
        this.textChip(tokens, fonts, "collapse", "Collapse", (_event, cx) => this.collapseAll(cx))
      );
  }

  filterContent(query, caret, tokens, fonts) {
    if (query === "")
      return [
        caret,
        typed(div(), fonts.body, 12, tokens.t3).whitespace_nowrap().child("Filter open folders"),
      ];
    return [typed(div(), fonts.mono, 12, tokens.t1).whitespace_nowrap().child(query), caret];
  }

  filterBar(tokens, fonts) {
    const caret = div()
      .w(1)
      .h(16)
      .flex_none()
      .bg(tokens.blue)
      .when(!this.host.look.reduceMotion(), (el) => pulsing(el, CARET_FADE));
    const { query } = this.filter;
    const field = h_flex()
      .id("explorer-filter")
      .flex_1()
      .min_w(0)
      .h(24)
      .px(8)
      .gap(1)
      .items_center()
      .overflow_hidden()
      .rounded(6)
      .bg(tokens.input)
      .border(1)
      .border_color(tokens.ring)
      .children(this.filterContent(query, caret, tokens, fonts));
    return h_flex()
      .h(FILTER_HEIGHT)
      .w_full()
      .flex_none()
      .items_center()
      .gap(8)
      .px(10)
      .border_b(1)
      .border_color(tokens.hairline)
      .child(field)
      .child(
        typed(div(), fonts.mono, 10.5, tokens.t3)
          .flex_none()
          .whitespace_nowrap()
          .child(counterText(this.filter, this.matches.length, this.matches.length))
      );
  }

  noticeBar(tokens, fonts) {
    const { text, path } = this.notice;
    return h_flex()
      .flex_none()
      .w_full()
      .items_center()
      .gap(8)
      .px(10)
      .py(6)
      .border_t(1)
      .border_color(tokens.hairline)
      .bg(tokens.band)
      .child(typed(div(), fonts.body, 12, tokens.t2).flex_1().min_w(0).truncate().child(text))
      .when(path !== null, (el) =>
        el
          .child(
            this.textChip(tokens, fonts, "notice-editor", "Open in VS Code", (_event, cx) =>
              this.launchEditor(path, cx)
            )
          )
          .child(
            this.textChip(tokens, fonts, "notice-reveal", "Reveal in Finder", (_event, cx) =>
              this.launch([revealArgv(path)], cx)
            )
          )
      );
  }

  centered(text, tokens, fonts) {
    return div()
      .flex_1()
      .min_h(0)
      .child(emptyText(tokens, fonts, text));
  }

  list(tokens, fonts) {
    const on = {
      press: (row, event, cx) => this.onRowPress(row, event, cx),
      click: (row, event, cx) => this.onRowClick(row, event, cx),
      secondary: (row, event, cx) => this.onRowSecondary(row, event, cx),
      recent: () => this.lastDown,
    };
    const active = this.activeGuide();
    const rows = rowList({
      id: "explorer-rows",
      rows: this.rows,
      rowSize: ROW_HEIGHT,
      keyOf: (row) => row.key,
      build: (row) => this.rowView(row, tokens, fonts, active),
      scroll: this.scroll,
      on,
    });
    return div()
      .id("explorer-body")
      .relative()
      .flex_1()
      .min_h(0)
      .on_mouse_down("left", (event, cx) => this.onBodyPress(event, cx))
      .on_mouse_down("right", (_event, cx) => cx.stop_propagation())
      .child(rows)
      .child(Scrollbar.vertical("explorer-rows").absolute().inset_0());
  }

  body(tokens, fonts) {
    if (this.fatal !== null) return this.centered(this.fatal, tokens, fonts);
    if (this.filter !== null && this.filter.query !== "" && this.matches.length === 0)
      return this.centered("No match in open folders", tokens, fonts);
    if (this.rows.length === 0) return this.centered("Loading…", tokens, fonts);
    return this.list(tokens, fonts);
  }

  render() {
    const look = this.host.look;
    const tokens = look.tokens();
    const fonts = look.fonts();
    this.syncMarks();
    this.syncProblems();
    return v_flex()
      .id("explorer")
      .size_full()
      .min_h(0)
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.onKey(event, cx))
      .child(this.toolbar(tokens, fonts))
      .when(this.filter !== null, (el) => el.child(this.filterBar(tokens, fonts)))
      .child(this.body(tokens, fonts))
      .when(this.notice !== null, (el) => el.child(this.noticeBar(tokens, fonts)));
  }
}
