import { View, div, image } from "gpui-kit";
import { Scrollbar, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { checking } from "herdr";
import { exec, watchFolder } from "../../shared/lib/io/commands.js";
import { pulsing } from "../../shared/ui/pulse.js";
import { cursor, emptyText, headerBand, pocketChips, typed } from "./chrome.js";
import { navigate as moveFocus } from "./fsutil.js";
import iconMap from "./iconmap.js";
import { iconPath, pickIcon } from "./iconpick.js";
import { followLifecycle, registerClose } from "./lifecycle.js";
import { chipButton, fontsOf } from "./scmui.js";
import { LOADING_PULSE } from "./theme.js";
import {
  ProblemsService,
  ROW_HEIGHT,
  buildRows,
  filterCounts,
  limitsFrom,
  nextFilter,
  oneLine,
  openRequestFor,
  savedPaths,
} from "./problems.js";

export const HINTS = [
  { keys: "↑ ↓", label: "Move" },
  { keys: "⏎", label: "Open" },
  { keys: "r", label: "Refresh" },
  { keys: "t", label: "Run tsc" },
  { keys: "[ ]", label: "Filter" },
];

export const DETAIL_LINES = 6;

const PAD = 6;
const INDENT = 14;
const ICON = 16;
const GAP = 6;
const CURSOR_SLOT = 11;
const NOTE_INSET = CURSOR_SLOT + ICON + GAP * 2;
const SUMMARY_HEIGHT = 34;
const DOT = 8;
const FILTER_LABELS = { all: "All", error: "Errors", warning: "Warnings" };
const NO_TSC_TARGET =
  "No changed TypeScript files. Focus a repository row and press t to check it anyway.";
const COMMANDS = {
  expand: (panel, path) => panel.collapsed.delete(path),
  collapse: (panel, path) => panel.collapsed.add(path),
  toggle: (panel, path) => panel.toggleKey(path),
  open: (panel, path) => panel.openRow(panel.index.get(path), { preview: false }),
};
const KEYS = {
  r: (panel) => panel.service.refresh(),
  t: (panel, cx) => panel.runTsc(cx),
  "[": (panel, cx) => panel.setFilter(nextFilter(panel.filter, -1), cx),
  "]": (panel, cx) => panel.setFilter(nextFilter(panel.filter, 1), cx),
};

let shared = null;

export function sharedProblems(config) {
  if (shared === null)
    shared = new ProblemsService({ exec, watch: watchFolder, limits: limitsFrom(config) });
  return shared;
}

function isSelectable(row) {
  return row !== undefined && (row.kind === "folder" || row.kind === "file");
}

function severityDot(tokens, severity) {
  if (severity === "error")
    return div()
      .w(DOT)
      .h(DOT)
      .flex_none()
      .rounded(DOT / 2)
      .bg(tokens.red);
  return div().w(DOT).h(DOT).flex_none().rounded(2).bg(tokens.amber);
}

function countChips(tokens, fonts, counts) {
  const chip = (severity) =>
    h_flex()
      .flex_none()
      .gap(4)
      .items_center()
      .child(severityDot(tokens, severity))
      .child(typed(div(), fonts.mono, 10.5, tokens.t2).child(String(counts[severity])));
  return h_flex()
    .flex_none()
    .gap(8)
    .items_center()
    .when(counts.error > 0, (el) => el.child(chip("error")))
    .when(counts.warning > 0, (el) => el.child(chip("warning")));
}

function metaChip(tokens, fonts, text) {
  return typed(div(), fonts.mono, 10.5, tokens.t3)
    .flex_none()
    .px(5)
    .h(16)
    .flex()
    .items_center()
    .rounded(4)
    .bg(tokens.raise2)
    .max_w(110)
    .truncate()
    .child(text);
}

export default class ProblemsPanel extends View {
  init(props, cx) {
    this.cx = cx;
    this.host = props.host;
    registerClose(this.host, props.key, this, cx);
    this.request = props.request;
    this.focused = props.focused === true;
    this.service = props.service ?? sharedProblems(this.host.config);
    this.handle = cx.focus_handle();
    this.scroll = VirtualListScrollHandle.new();
    this.runtime = { spawn: (task) => cx.spawn(task), sleep: (ms) => cx.sleep(ms) };
    this.filter = "all";
    this.collapsed = new Set();
    this.focusKey = null;
    this.pendingFocus = null;
    this.entries = [];
    this.rows = [];
    this.index = new Map();
    this.clicks = 1;
    this.offs = [];
    this.disposed = false;
    this.wantPath = null;
    this.limits = limitsFrom(this.host.config);
    this.shown = props.visible !== false;
    if (checking()) return;
    this.start(cx);
  }

  start(cx) {
    this.service.bind(this.runtime);
    this.offs.push(this.service.subscribe(() => this.rebuild()));
    const unsubscribe = this.host.store.subscribe?.(this, cx);
    if (typeof unsubscribe === "function") this.offs.push(unsubscribe);
    this.listenForSaves();
    this.service.sync(this.host.store.repos());
    this.takeRequest(this.request);
  }

  listenForSaves() {
    const off = this.host.onSaved?.((saved) => this.service.lintPaths(savedPaths(saved)));
    if (typeof off === "function") this.offs.push(off);
    if (this.shown) this.service.follow(this);
  }

  update(props) {
    const was = this.focused;
    this.host = props.host;
    this.focused = props.focused === true;
    if (this.focused && !was) this.handle.focus();
    followLifecycle(this, props, this.cx);
    if (this.disposed || props.request === this.request) return;
    this.request = props.request;
    this.takeRequest(props.request);
  }

  takeRequest(request) {
    if (typeof request?.repoId === "string") this.pendingFocus = `repo:${request.repoId}`;
    if (typeof request?.path === "string" && request.path.startsWith("/"))
      this.wantPath = request.path;
    this.claimPath();
    this.rebuild();
  }

  claimPath() {
    if (this.wantPath === null || this.service.repoOfPath(this.wantPath) === null) return;
    this.service.lintPaths([this.wantPath], { immediate: true });
    this.wantPath = null;
  }

  storeChanged(_cx) {
    this.service.sync(this.host.store.repos());
    this.claimPath();
  }

  async close(_cx) {
    this.dispose();
  }

  setVisible(visible) {
    if (visible === this.shown) return;
    this.shown = visible;
    if (this.disposed || checking()) return;
    if (!visible) {
      this.service.unfollow(this);
      return;
    }
    this.service.bind(this.runtime);
    this.service.sync(this.host.store.repos());
    this.service.follow(this);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const off of this.offs.splice(0)) off();
    this.service.unfollow(this);
    this.service.unbind(this.runtime);
    this.scroll.release();
  }

  rebuild() {
    this.entries = this.service.entries(this.filter);
    this.rows = buildRows({
      entries: this.entries,
      collapsed: this.collapsed,
      maxPerFile: this.limits.maxRowsPerFile,
    });
    this.index = new Map(this.rows.map((row) => [row.key, row]));
    if (this.pendingFocus !== null && this.index.has(this.pendingFocus)) {
      this.focusKey = this.pendingFocus;
      this.pendingFocus = null;
    }
    if (this.focusKey !== null && !this.index.has(this.focusKey)) this.focusKey = null;
    this.cx.notify();
  }

  setFilter(filter, cx) {
    if (filter === this.filter) return;
    this.filter = filter;
    this.rebuild();
    cx.notify();
  }

  toggleKey(key) {
    if (this.collapsed.has(key)) {
      this.collapsed.delete(key);
      return;
    }
    this.collapsed.add(key);
  }

  runTsc(cx) {
    const row = this.index.get(this.focusKey);
    let ids = this.service.tscCandidates();
    if (row !== undefined) ids = [row.repoId];
    if (ids.length === 0) {
      this.host.say?.(NO_TSC_TARGET);
      return;
    }
    cx.spawn(() => this.service.runTsc(ids));
  }

  openRow(row, options) {
    const request = openRequestFor(row, options);
    if (request !== null) this.host.open(request);
  }

  pick(key, cx) {
    const row = this.index.get(key);
    if (!isSelectable(row)) return;
    this.focusKey = key;
    if (row.kind === "folder") {
      this.toggleKey(key);
      this.rebuild();
    }
    this.openRow(row, { preview: this.clicks < 2 });
    cx.notify();
  }

  onPress(event, cx) {
    cx.stop_propagation();
    this.clicks = event.click_count ?? 1;
    this.handle.focus();
  }

  reveal() {
    const at = this.rows.findIndex((row) => row.key === this.focusKey);
    if (at >= 0) this.scroll.scroll_to_item(at);
  }

  onKey(event, cx) {
    const key = event.keystroke;
    const action = KEYS[key];
    if (action !== undefined) {
      cx.stop_propagation();
      action(this, cx);
      return;
    }
    const move = moveFocus(this.rows, this.focusKey, key);
    if (move === null) return;
    cx.stop_propagation();
    this.focusKey = move.focus;
    if (move.command !== null) {
      COMMANDS[move.command.name](this, move.command.path);
      this.rebuild();
    }
    this.reveal();
    cx.notify();
  }

  cursorSlot(focused, tokens) {
    if (focused) return cursor(tokens, this.host.config.pokecodeDir);
    return div().w(CURSOR_SLOT).h(12).flex_none();
  }

  frame(row, tokens) {
    const focused = row.key === this.focusKey;
    return h_flex()
      .h(ROW_HEIGHT)
      .w_full()
      .flex_none()
      .relative()
      .items_center()
      .gap(GAP)
      .pl(PAD + row.depth * INDENT)
      .pr(8)
      .cursor_pointer()
      .when(focused, (el) =>
        el
          .bg(tokens.selected)
          .child(div().absolute().inset_0().rounded(6).border(1).border_color(tokens.selectedRing))
      )
      .child(this.cursorSlot(focused, tokens));
  }

  folderIcon(row) {
    const kind = row.level === "repo" ? "folder" : "file";
    return image(iconPath(pickIcon(row.name, kind, row.open, iconMap), iconMap))
      .w(ICON)
      .h(ICON)
      .flex_none();
  }

  folderRow(row, tokens, fonts) {
    return this.frame(row, tokens)
      .child(this.folderIcon(row))
      .child(typed(div(), fonts.body, 12.5, tokens.t1).flex_1().min_w(0).truncate().child(row.name))
      .when(row.level === "repo" && row.branch !== null, (el) =>
        el.child(metaChip(tokens, fonts, row.branch))
      )
      .when(row.level === "repo" && row.readOnly, (el) =>
        el.child(metaChip(tokens, fonts, "⊘ read-only"))
      )
      .child(countChips(tokens, fonts, row.counts));
  }

  problemRow(row, tokens, fonts) {
    const { problem } = row;
    return this.frame(row, tokens)
      .child(
        div()
          .w(ICON)
          .h(ICON)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .child(severityDot(tokens, problem.severity))
      )
      .child(
        typed(div(), fonts.body, 12.5, tokens.t1)
          .flex_1()
          .min_w(0)
          .truncate()
          .child(oneLine(problem.message))
      )
      .when(problem.rule !== null, (el) =>
        el.child(
          typed(div(), fonts.mono, 11, tokens.t3)
            .flex_none()
            .max_w(150)
            .truncate()
            .child(problem.rule)
        )
      )
      .child(
        typed(div(), fonts.mono, 11, tokens.t3)
          .flex_none()
          .w(52)
          .text_right()
          .child(`${problem.line}:${problem.col}`)
      );
  }

  noteRow(row, tokens, fonts) {
    const color = { error: tokens.red, busy: tokens.t2, dim: tokens.t3 }[row.tone] ?? tokens.t3;
    return h_flex()
      .h(ROW_HEIGHT)
      .w_full()
      .flex_none()
      .items_center()
      .pl(PAD + NOTE_INSET + (row.depth - 1) * INDENT)
      .pr(8)
      .child(
        typed(div(), fonts.body, 12, color)
          .flex_1()
          .min_w(0)
          .truncate()
          .when(row.tone === "busy" && !this.host.reduceMotion?.(), (el) =>
            pulsing(el, LOADING_PULSE)
          )
          .child(row.text)
      );
  }

  rowView(row, tokens, fonts) {
    if (row.kind === "note") return this.noteRow(row, tokens, fonts);
    if (row.kind === "folder") return this.folderRow(row, tokens, fonts);
    return this.problemRow(row, tokens, fonts);
  }

  list(tokens, fonts) {
    const rows = this.rows;
    return div()
      .id("problems-body")
      .relative()
      .flex_1()
      .min_h(0)
      .on_mouse_down("left", (event, cx) => this.onPress(event, cx))
      .child(
        v_virtual_list(
          "problems-rows",
          rows.length,
          ROW_HEIGHT,
          (index) => rows[index].key,
          (range) =>
            rows.slice(range.start, range.end).map((row) => this.rowView(row, tokens, fonts))
        )
          .size_full()
          .track_scroll(this.scroll)
          .on_item_click((key, cx) => this.pick(key, cx))
      )
      .child(Scrollbar.vertical("problems-rows").absolute().inset_0());
  }

  busyText() {
    for (const entry of this.entries) {
      const busy = entry.notes.find((note) => note.tone === "busy");
      if (busy !== undefined) return busy.text;
    }
    return "";
  }

  summary(tokens, fonts) {
    const counts = filterCounts(this.entries);
    const items = Object.keys(FILTER_LABELS).map((id) => ({
      id,
      label: FILTER_LABELS[id],
      count: counts[id],
      onPress: (target, cx) => this.setFilter(target, cx),
    }));
    return h_flex()
      .id("problems-summary")
      .h(SUMMARY_HEIGHT)
      .w_full()
      .flex_none()
      .items_center()
      .gap(10)
      .px(10)
      .border_b(1)
      .border_color(tokens.hairline)
      .child(pocketChips(tokens, items, this.filter, fonts))
      .child(div().flex_1())
      .child(typed(div(), fonts.body, 11.5, tokens.t3).truncate().child(this.busyText()));
  }

  detail(tokens, fonts) {
    const row = this.index.get(this.focusKey);
    if (row?.level !== "problem") return null;
    const { problem } = row;
    const lines = problem.message.split("\n").slice(0, DETAIL_LINES);
    return v_flex()
      .id("problems-detail")
      .w_full()
      .flex_none()
      .gap(4)
      .px(12)
      .py(8)
      .border_t(1)
      .border_color(tokens.hairline)
      .bg(tokens.band)
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .child(
            typed(div(), fonts.mono, 11.5, tokens.t2)
              .flex_1()
              .min_w(0)
              .truncate()
              .child(`${problem.file}:${problem.line}:${problem.col}`)
          )
          .child(metaChip(tokens, fonts, problem.source))
          .when(problem.rule !== null, (el) => el.child(metaChip(tokens, fonts, problem.rule)))
      )
      .children(lines.map((line) => typed(div(), fonts.body, 12.5, tokens.t1).child(line)));
  }

  controls(tokens, fonts) {
    return [
      chipButton(tokens, fonts, {
        id: "problems-tsc",
        label: "Run tsc",
        onPress: (_event, cx) => this.runTsc(cx),
      }),
      chipButton(tokens, fonts, {
        id: "problems-refresh",
        label: "Refresh",
        onPress: () => this.service.refresh(),
      }),
    ];
  }

  body(tokens, fonts) {
    if (this.rows.length === 0)
      return div()
        .flex_1()
        .min_h(0)
        .child(emptyText(tokens, fonts, "Waiting for repositories…"));
    return this.list(tokens, fonts);
  }

  render(_cx) {
    const tokens = this.host.look.tokens();
    const fonts = fontsOf(this.host);
    const detail = this.detail(tokens, fonts);
    return v_flex()
      .id("problems-panel")
      .size_full()
      .min_h(0)
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.onKey(event, cx))
      .child(headerBand(tokens, "Problems", [], this.controls(tokens, fonts), fonts))
      .child(this.summary(tokens, fonts))
      .child(this.body(tokens, fonts))
      .when(detail !== null, (el) => el.child(detail));
  }
}
