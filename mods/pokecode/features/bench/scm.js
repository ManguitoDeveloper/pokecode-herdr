import { View, div } from "gpui-kit";
import { Input, InputState, Scrollbar, h_flex, v_flex } from "gpui-base";
import { agents, panes } from "herdr";
import { spriteIn } from "../../shared/assets/assets.js";
import { dropText, trackText } from "../../shared/ui/text-focus.js";
import { fileRef, refsOf } from "./refs.js";
import { chipWidth, headerBand, pocketChips, typed } from "./chrome.js";
import {
  agentsWorkingIn,
  boxWidth,
  confirmBox,
  initialConfirm,
  multiConfirmSpec,
  reduceConfirm,
} from "./confirm.js";
import { isMenuKey } from "./contextmenu.js";
import {
  ALL_POCKET,
  MODES,
  absolutePath,
  buildRows,
  canCommit,
  changeTotals,
  commitTarget,
  describeRow,
  groupFor,
  isSelectable,
  isTop,
  moveSelection,
  nextPocket,
  openRequest,
  pocketsOf,
  resolveSelection,
  rowActions,
  toggleCollapseAll,
  validPocket,
} from "./scmmodel.js";
import { createRowScroll, releaseRowScroll, revealRow, rowList } from "./rowlist.js";
import { ROW_GAP, renderRow, rowHeight } from "./scmrows.js";
import {
  OPEN_LIMIT,
  describeSelection,
  filesOfGroups,
  openTargets,
  selectionActions,
  writeArgument,
  writeGroups,
} from "./scmselect.js";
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
import { chipButton, fontsOf, pressable } from "./scmui.js";
import { followLifecycle } from "./lifecycle.js";
import { plural } from "./viewerkit.js";

export const HINTS = [
  { keys: "↑ ↓", label: "Move" },
  { keys: "⏎", label: "Open diff" },
  { keys: "s", label: "Stage" },
  { keys: "u", label: "Unstage" },
  { keys: "d", label: "Discard" },
  { keys: "a", label: "Attach" },
  { keys: "p", label: "Problems" },
  { keys: "g", label: "Graph" },
  { keys: "[ ]", label: "Pockets" },
];

const PAGE_HINTS = [{ keys: "[ ]", label: "Pockets" }];
const HEADER_BUTTONS = [
  { id: "problems", label: "Problems", press: (view) => view.openProblems() },
  { id: "graph", label: "Graph", press: (view) => view.openGraph(null) },
];
const READ_ONLY_MARK = "⊘";
const EMPTY_REQUEST = {
  path: null,
  repoId: null,
  side: null,
  rev: null,
  line: null,
  col: null,
  preview: false,
  split: null,
};

const KEY_HANDLERS = {
  up: (view, cx, event) => view.moveBy(-1, cx, event.modifiers?.shift === true),
  down: (view, cx, event) => view.moveBy(1, cx, event.modifiers?.shift === true),
  enter: (view, cx) => view.enterKey(cx),
  left: (view, cx) => view.foldKey(true, cx),
  right: (view, cx) => view.foldKey(false, cx),
  s: (view, cx) => view.keyAction("stage", cx),
  u: (view, cx) => view.keyAction("unstage", cx),
  d: (view, cx) => view.keyAction("discard", cx),
  a: (view, cx) => view.attachKey(cx),
  g: (view) => view.openGraph(view.selectedRow(view.rows())),
  p: (view) => view.openProblems(),
  "[": (view, cx) => view.stepPocket(-1, cx),
  "]": (view, cx) => view.stepPocket(1, cx),
};

function noModifiers(event) {
  const held = event.modifiers ?? {};
  return !held.platform && !held.control && !held.alt;
}

export default class Scm extends View {
  init(props, cx) {
    this.host = props.host;
    this.focused = props.focused === true;
    this.store = this.host.store;
    this.pocket = ALL_POCKET;
    this.mode = MODES[0];
    this.collapsed = new Set();
    this.collapsedVersion = 0;
    this.selected = null;
    this.selection = emptySelection();
    this.selectionRows = null;
    this.keyedPress = null;
    this.modifiers = {};
    this.fallback = null;
    this.clicks = 1;
    this.memos = new Map();
    this.size = null;
    this.confirm = null;
    this.typing = false;
    this.target = null;
    this.messages = new Map();
    this.cache = null;
    this.handle = cx.focus_handle();
    this.scroll = createRowScroll();
    this.input = InputState.new({ placeholder: "Commit message" });
    this.input.on("change", (_event, task) => this.onMessage(task));
    this.input.on("submit", (_event, task) => this.commit(task));
    trackText(this.input, {
      changed: (on, task) => this.setTyping(on, task),
      shown: () => this.visible !== false && this.hasCommitBox(),
    });
    this.unsubscribe = this.store.subscribe(this, cx);
  }

  update(props, _cx) {
    const was = this.focused;
    this.host = props.host;
    this.focused = props.focused === true;
    if (this.focused && !was) this.handle.focus();
    followLifecycle(this, props);
  }

  setVisible(visible) {
    this.visible = visible;
  }

  hasCommitBox() {
    return this.store.committing() !== null || canCommit(this.currentTarget());
  }

  async close(_cx) {
    this.unsubscribe?.();
    releaseRowScroll(this.scroll);
    dropText(this.input);
    this.input.release();
  }

  memo(slot, deps, build) {
    const hit = this.memos.get(slot);
    if (hit !== undefined && hit.deps.every((dep, index) => dep === deps[index])) return hit.value;
    const value = build();
    this.memos.set(slot, { deps, value });
    return value;
  }

  pockets() {
    const repos = this.store.repos();
    return this.memo("pockets", [repos], () => pocketsOf(repos));
  }

  storeChanged(_cx) {
    this.syncTarget();
  }

  setTyping(on, cx) {
    this.typing = on;
    cx.notify();
  }

  say(text) {
    this.host.say?.(text);
  }

  rows() {
    const repos = this.store.repos();
    const pocket = validPocket(this.pockets(), this.pocket);
    const hit = this.cache;
    const same =
      hit &&
      hit.repos === repos &&
      hit.pocket === pocket &&
      hit.mode === this.mode &&
      hit.version === this.collapsedVersion;
    if (same) return hit.value;
    const value = buildRows(repos, { pocket, mode: this.mode, collapsed: this.collapsed });
    this.cache = { repos, pocket, mode: this.mode, version: this.collapsedVersion, value };
    return value;
  }

  selectedKey(rows) {
    return this.memo("key", [rows, this.selected, this.fallback], () => {
      if (
        this.selected !== null &&
        rows.some((row) => row.key === this.selected && isSelectable(row))
      )
        return this.selected;
      const selectable = rows.filter(isSelectable);
      if (this.fallback !== null && selectable.length > 0)
        return selectable[Math.min(this.fallback, selectable.length - 1)].key;
      return resolveSelection(rows, null);
    });
  }

  selectedRow(rows) {
    const key = this.selectedKey(rows);
    return this.memo("row", [rows, key], () => rows.find((row) => row.key === key) ?? null);
  }

  liveSelection(rows) {
    if (this.selectionRows !== rows) {
      this.selection = prune(this.selection, rows);
      this.selectionRows = rows;
    }
    return this.selection;
  }

  basis(rows) {
    return withFocus(this.liveSelection(rows), this.selectedKey(rows));
  }

  marks(rows) {
    return { focus: this.selectedKey(rows), keys: this.basis(rows).keys };
  }

  selectedRows(rows = this.rows()) {
    const selection = this.liveSelection(rows);
    const focus = this.selectedKey(rows);
    return this.memo("picked", [rows, selection, focus], () =>
      inOrder(withFocus(selection, focus), rows, isSelectable)
    );
  }

  selectedRefs() {
    const refs = refsOf(this.selectedRows().map((row) => this.refOf(row)));
    return [...new Map(refs.map((ref) => [ref.path, ref])).values()];
  }

  rememberPlace(row) {
    this.fallback = this.rows()
      .filter(isSelectable)
      .findIndex((candidate) => candidate.key === row.key);
    this.selected = null;
    this.selection = emptySelection();
  }

  focusOn(key, cx) {
    this.selected = key;
    this.fallback = null;
    this.syncTarget();
    cx.notify();
  }

  select(key, cx) {
    this.selection = single(key);
    this.focusOn(key, cx);
  }

  currentTarget() {
    const repos = this.store.repos();
    const rows = this.rows();
    const key = this.selectedKey(rows);
    const pocket = validPocket(this.pockets(), this.pocket);
    return this.memo("target", [repos, rows, key, pocket], () =>
      commitTarget(repos, rows, key, pocket)
    );
  }

  syncTarget() {
    const next = this.currentTarget()?.id ?? null;
    if (next === this.target) return;
    if (this.target !== null) this.messages.set(this.target, this.input.value());
    this.target = next;
    this.input.set_value(this.messages.get(next) ?? "");
  }

  onMessage(cx) {
    if (this.target !== null) this.messages.set(this.target, this.input.value());
    cx.notify();
  }

  setPocket(id, cx) {
    this.pocket = id;
    this.selected = null;
    this.selection = emptySelection();
    this.fallback = null;
    this.syncTarget();
    cx.notify();
  }

  stepPocket(step, cx) {
    const pockets = this.pockets();
    this.setPocket(nextPocket(pockets, validPocket(pockets, this.pocket), step), cx);
  }

  toggleKey(key, cx) {
    if (this.collapsed.has(key)) this.collapsed.delete(key);
    else this.collapsed.add(key);
    this.collapsedVersion += 1;
    cx.notify();
  }

  setFolded(row, folded, cx) {
    if (row.kind === "file") return;
    if (folded === this.collapsed.has(row.key)) return;
    this.toggleKey(row.key, cx);
  }

  toggleMode(cx) {
    this.mode = this.mode === "tree" ? "list" : "tree";
    cx.notify();
  }

  collapseAll(cx) {
    this.collapsed = toggleCollapseAll(this.store.repos(), this.collapsed);
    this.collapsedVersion += 1;
    cx.notify();
  }

  refresh(cx) {
    this.store.refresh();
    cx.notify();
  }

  speciesIcon(repo) {
    if (repo.species === null) return undefined;
    return spriteIn(this.host.config.pokecodeDir, `${repo.species}/icon@half.png`);
  }

  openDiff(row, preview) {
    this.host.open(openRequest(row.repo, row.file, preview));
  }

  openFile(row) {
    this.host.open({
      ...EMPTY_REQUEST,
      kind: "code",
      path: absolutePath(row.repo, row.file),
      repoId: row.repo.id,
    });
  }

  openAsTab() {
    this.host.open({ ...EMPTY_REQUEST, kind: "view", view: "scm" });
  }

  pressRow(row, event, cx) {
    this.handle.focus();
    this.select(row.key, cx);
    if (row.kind === "file") {
      this.openDiff(row, event.click_count < 2);
      return;
    }
    this.toggleKey(row.key, cx);
  }

  refOf(row) {
    if (row.kind === "file" && row.file.status === "D") return null;
    if (row.kind === "file") {
      return fileRef({
        path: absolutePath(row.repo, row.file),
        folder: row.file.path.endsWith("/"),
        relative: row.file.path,
      });
    }
    if (row.kind === "folder")
      return fileRef({ path: `${row.repo.root}/${row.path}`, folder: true, relative: row.path });
    return null;
  }

  openMenu(event) {
    const refs = this.selectedRefs();
    if (refs.length === 0) return;
    this.host.refs.menu(refs, event, { restore: () => this.handle.focus() });
  }

  pickSecondary(row, event, cx) {
    cx.stop_propagation();
    this.handle.focus();
    const rows = this.rows();
    this.selection = secondarySelect(this.basis(rows), row.key);
    this.focusOn(row.key, cx);
    this.openMenu(event);
  }

  noteClick(event) {
    this.clicks = event.click_count ?? 1;
    this.modifiers = event.modifiers ?? {};
  }

  armDrag(row, event, cx) {
    this.noteClick(event);
    cx.stop_propagation();
    this.keyedPress = null;
    if (isSelectable(row)) {
      const rows = this.rows();
      this.selection = pressSelect(this.basis(rows), rows, row.key, event.modifiers, isSelectable);
      if (isKeyed(event.modifiers)) this.keyedPress = row.key;
      this.focusOn(row.key, cx);
    }
    const refs = this.selectedRefs();
    if (refs.length > 0 && this.selection.keys.has(row.key)) this.host.refs.press(refs, event);
  }

  keyedClick(row, modifiers, cx) {
    this.handle.focus();
    if (!isSelectable(row)) return;
    if (this.keyedPress !== row.key) {
      const rows = this.rows();
      this.selection = clickSelect(this.basis(rows), rows, row.key, modifiers, isSelectable);
      this.focusOn(row.key, cx);
    }
    this.keyedPress = null;
    cx.notify();
  }

  clickRow(row, event, cx) {
    if (this.host.refs.dragged()) return;
    const modifiers = event.modifiers ?? {};
    if (isKeyed(modifiers)) {
      this.keyedClick(row, modifiers, cx);
      return;
    }
    this.pressRow(row, { click_count: event.click_count ?? this.clicks }, cx);
  }

  menuKeyRow() {
    this.openMenu(undefined);
  }

  attachKey(cx) {
    const refs = this.selectedRefs();
    if (refs.length > 0) this.host.refs.attach(refs, cx);
  }

  actionsFor(rows) {
    if (rows.length === 0) return [];
    if (rows.length === 1) return rowActions(rows[0]);
    return selectionActions(rows);
  }

  pressAction(action, cx) {
    this.handle.focus();
    this.perform(action, this.selectedRows(), cx);
  }

  afterWrite(result, cx) {
    if (!result.ok) this.say(result.error);
    cx.notify();
  }

  async writeAll(action, groups) {
    let outcome = { ok: true };
    for (const group of groups) {
      const result = await this.store[action](group.repo.id, writeArgument(action, group));
      if (!result.ok && outcome.ok) outcome = result;
    }
    return outcome;
  }

  runWrite(rows, action, cx) {
    const groups = writeGroups(rows, action);
    if (groups.length === 0) return;
    this.rememberPlace(rows[0]);
    this.writeAll(action, groups).then((result) => this.afterWrite(result, cx));
  }

  askDiscard(rows, cx) {
    const groups = writeGroups(rows, "discard").map((group) => ({
      ...group,
      working: agentsWorkingIn(group.repo.root, agents(), panes()),
    }));
    if (groups.length === 0) return;
    this.confirm = {
      groups,
      files: filesOfGroups(groups),
      spec: multiConfirmSpec(groups),
      state: initialConfirm(),
      row: rows[0],
    };
    this.handle.focus();
    cx.notify();
  }

  resolveConfirm(choice, cx) {
    if (this.confirm === null) return;
    const { groups, row } = this.confirm;
    this.confirm = null;
    if (choice === "discard") {
      this.rememberPlace(row);
      this.writeAll("discard", groups).then((result) => this.afterWrite(result, cx));
    }
    cx.notify();
  }

  openLimited(rows, open) {
    rows.slice(0, OPEN_LIMIT).forEach(open);
    if (rows.length > OPEN_LIMIT)
      this.say(`Opened the first ${OPEN_LIMIT} of ${plural(rows.length, "file")}.`);
  }

  openFiles(rows) {
    if (rows.length === 1) {
      this.openFile(rows[0]);
      return;
    }
    this.openLimited(openTargets(rows), (row) => this.openFile(row));
  }

  openGraph(row) {
    const repo = row?.repo ?? this.currentTarget() ?? this.store.repos().find(isTop) ?? null;
    this.host.open({ ...EMPTY_REQUEST, kind: "graph", repoId: repo?.id ?? null });
  }

  openProblems() {
    this.host.open({ ...EMPTY_REQUEST, kind: "problems" });
  }

  perform(action, rows, cx) {
    if (action === "graph") this.openGraph(rows[0]);
    if (action === "open") this.openFiles(rows);
    if (action === "stage" || action === "unstage") this.runWrite(rows, action, cx);
    if (action === "discard") this.askDiscard(rows, cx);
  }

  keyAction(action, cx) {
    const rows = this.selectedRows();
    if (!this.actionsFor(rows).some((candidate) => candidate.id === action)) return;
    this.perform(action, rows, cx);
  }

  commit(cx) {
    const target = this.currentTarget();
    if (!canCommit(target)) {
      this.say("Stage something to commit.");
      return;
    }
    this.store.commit(target.id, this.input.value()).then((result) => {
      if (result.ok) {
        this.messages.delete(target.id);
        this.input.set_value("");
      }
      if (!result.ok) this.say(result.error);
      cx.notify();
    });
    this.tickCommit(cx);
  }

  tickCommit(cx) {
    cx.spawn(async (task) => {
      while (this.store.committing() !== null) {
        await task.sleep(1000);
        task.notify();
      }
    });
  }

  confirmKey(event, cx) {
    const outcome = reduceConfirm(this.confirm.state, event.key);
    this.confirm = { ...this.confirm, state: outcome.state };
    if (outcome.result !== null) this.resolveConfirm(outcome.result, cx);
    cx.stop_propagation();
    cx.notify();
  }

  typingKey(event, cx) {
    if (event.key !== "escape") return;
    this.handle.focus();
    cx.stop_propagation();
    cx.notify();
  }

  moveBy(step, cx, extend = false) {
    const rows = this.rows();
    const next = moveSelection(rows, this.selectedKey(rows), step);
    if (next === null) return;
    if (extend) {
      this.selection = extendTo(this.basis(rows), rows, next, isSelectable);
      this.focusOn(next, cx);
    }
    if (!extend) this.select(next, cx);
    const index = rows.findIndex((row) => row.key === next);
    if (index >= 0) revealRow(this.scroll, index, rows.length);
  }

  enterKey(cx) {
    const picked = this.selectedRows();
    if (picked.length > 1) {
      this.openLimited(
        picked.filter((row) => row.kind === "file"),
        (row) => this.openDiff(row, false)
      );
      return;
    }
    const row = this.selectedRow(this.rows());
    if (row === null) return;
    if (row.kind === "file") {
      this.openDiff(row, true);
      return;
    }
    this.toggleKey(row.key, cx);
  }

  foldKey(folded, cx) {
    const row = this.selectedRow(this.rows());
    if (row !== null) this.setFolded(row, folded, cx);
  }

  onKey(event, cx) {
    if (this.confirm !== null) {
      this.confirmKey(event, cx);
      return;
    }
    if (this.typing) {
      this.typingKey(event, cx);
      return;
    }
    if (isMenuKey(event)) {
      this.menuKeyRow();
      cx.stop_propagation();
      return;
    }
    if (this.selectionKey(event, cx)) return;
    const handler = KEY_HANDLERS[event.key];
    if (handler === undefined || !noModifiers(event)) return;
    handler(this, cx, event);
    cx.stop_propagation();
  }

  selectionKey(event, cx) {
    const rows = this.rows();
    const held = event.modifiers ?? {};
    const wantsAll = event.key === "a" && (held.platform === true || held.control === true);
    const wantsClear = event.key === "escape" && this.liveSelection(rows).keys.size > 1;
    if (!wantsAll && !wantsClear) return false;
    if (wantsAll) this.selection = selectAll(rows, isSelectable, this.selectedKey(rows));
    if (wantsClear) this.selection = focusOnly(this.selectedKey(rows));
    cx.stop_propagation();
    cx.notify();
    return true;
  }

  onSize(size, cx) {
    if (this.size?.width === size.width && this.size?.height === size.height) return;
    this.size = size;
    cx.notify();
  }

  controls(t, f) {
    return [
      chipButton(t, f, { id: "refresh", label: "↻", onPress: (_event, cx) => this.refresh(cx) }),
      chipButton(t, f, {
        id: "collapse",
        label: "−",
        onPress: (_event, cx) => this.collapseAll(cx),
      }),
      chipButton(t, f, {
        id: "mode",
        label: this.mode === "tree" ? "Tree" : "List",
        onPress: (_event, cx) => this.toggleMode(cx),
      }),
      chipButton(t, f, { id: "tab", label: "↗", onPress: () => this.openAsTab() }),
    ];
  }

  headerButtons(t, f) {
    return HEADER_BUTTONS.map((button) =>
      chipButton(t, f, { id: button.id, label: button.label, onPress: () => button.press(this) })
    );
  }

  headerFit() {
    return {
      width: this.size?.width ?? null,
      widths: HEADER_BUTTONS.map((button) => chipWidth(button.label)),
    };
  }

  summaryText(repos) {
    const totals = changeTotals(repos);
    return `${plural(totals.files, "change")} in ${plural(totals.repos, "repo")}`;
  }

  toolbar(t, f, repos, count) {
    return h_flex()
      .id("scm-toolbar")
      .h(34)
      .w_full()
      .flex_none()
      .px(12)
      .gap(6)
      .items_center()
      .child(
        typed(div(), f.body, 12, t.t3).flex_1().min_w(0).truncate().child(this.summaryText(repos))
      )
      .when(count > 1, (el) =>
        el.child(
          typed(div(), f.mono, 10.5, t.t3)
            .flex_none()
            .whitespace_nowrap()
            .child(`${count} selected`)
        )
      )
      .children(this.controls(t, f));
  }

  pocketStrip(t, f, pockets, current) {
    const items = pockets.map((pocket) => ({
      id: pocket.id,
      label: pocket.label,
      data: true,
      mark: pocket.readOnly ? READ_ONLY_MARK : undefined,
      count: pocket.count,
      icon: pocket.repo ? this.speciesIcon(pocket.repo) : undefined,
      onPress: (id, cx) => this.setPocket(id, cx),
    }));
    return div()
      .id("scm-pockets")
      .h(40)
      .w_full()
      .flex_none()
      .px(8)
      .flex()
      .items_center()
      .overflow_x_scroll()
      .border_b(1)
      .border_color(t.hairline)
      .child(pocketChips(t, items, current, f));
  }

  commitField(t) {
    return div()
      .id("scm-commit-field")
      .flex_1()
      .min_w(0)
      .h(30)
      .px(8)
      .flex()
      .items_center()
      .rounded(7)
      .border(1)
      .border_color(this.typing ? t.selectedRing : t.hairline)
      .bg(t.input)
      .cursor_text()
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .child(Input.new(this.input).h_full().w_full().text_size(12).text_color(t.t1));
  }

  commitButton(t, f, ready, busy) {
    const face = typed(h_flex(), f.body, 12.5, ready ? t.onAccent : t.t3)
      .id("scm-commit")
      .h(30)
      .px(12)
      .flex_none()
      .items_center()
      .rounded(7)
      .font_weight(500)
      .bg(ready ? t.blue : t.raise)
      .child(busy ? "Committing…" : "Commit");
    if (!ready) return face;
    return pressable(face, (_event, cx) => this.commit(cx));
  }

  commitStatus(t, f, committing) {
    const seconds = Math.max(0, Math.round((this.store.clock() - committing.startedAt) / 1000));
    const warning = committing.jest ? " · a Jest suite is running" : "";
    return typed(div(), f.body, 11.5, t.amber).child(
      `Committing… hooks running ${seconds}s${warning}`
    );
  }

  commitBox(t, f, target, pockets) {
    const committing = this.store.committing();
    if (committing === null && !canCommit(target)) return null;
    const subject = target ?? this.store.repoById(committing.repoId);
    const busy = committing !== null;
    const ready = !busy && this.input.value().trim() !== "";
    const several = pockets.length > 2 || groupFor(this.store.repos(), subject).length > 1;
    return v_flex()
      .id("scm-commit-box")
      .w_full()
      .flex_none()
      .px(10)
      .py(8)
      .gap(6)
      .border_b(1)
      .border_color(t.hairline)
      .when(several, (el) =>
        el.child(typed(div(), f.body, 10, t.t3).child(`COMMIT TO ${subject.name.toUpperCase()}`))
      )
      .child(
        h_flex()
          .gap(6)
          .child(this.commitField(t))
          .child(this.commitButton(t, f, ready, busy))
      )
      .when(busy, (el) => el.child(this.commitStatus(t, f, committing)));
  }

  heights(rows) {
    return this.memo("heights", [rows], () => rows.map(rowHeight));
  }

  list(t, f, rows, marks) {
    return div()
      .flex_1()
      .min_h(0)
      .w_full()
      .relative()
      .px(6)
      .on_mouse_down("left", (event) => this.noteClick(event))
      .child(
        rowList({
          id: "scm-list",
          rows,
          rowSize: this.heights(rows),
          keyOf: (row) => row.key,
          build: (row) => renderRow(this, t, f, row, marks),
          scroll: this.scroll,
          gap: ROW_GAP,
          on: {
            press: (row, event, cx) => this.armDrag(row, event, cx),
            click: (row, event, cx) => this.clickRow(row, event, cx),
            secondary: (row, event, cx) => this.pickSecondary(row, event, cx),
            recent: () => ({ click_count: this.clicks, modifiers: this.modifiers }),
          },
        })
      )
      .child(Scrollbar.vertical("scm-list").absolute().left(0).top(0).right(0).bottom(0));
  }

  actionStrip(t, f, rows) {
    const actions = this.actionsFor(rows);
    if (actions.length === 0) return null;
    return h_flex()
      .id("scm-actions")
      .w_full()
      .flex_none()
      .px(10)
      .py(6)
      .gap(6)
      .items_center()
      .border_t(1)
      .border_color(t.hairline)
      .children(
        actions.map((action) =>
          chipButton(t, f, {
            id: `act-${action.id}`,
            label: action.label,
            onPress: (_event, cx) => this.pressAction(action.id, cx),
          })
        )
      );
  }

  description(t, f, text) {
    const [first, second] = text.split("\n");
    return v_flex()
      .id("scm-description")
      .w_full()
      .h(52)
      .flex_none()
      .px(12)
      .py(8)
      .gap(2)
      .bg(t.well)
      .border_t(1)
      .border_color(t.hairline)
      .child(
        typed(div(), f.mono, 11.5, t.t1)
          .truncate()
          .child(first ?? "")
      )
      .child(
        typed(div(), f.body, 11.5, t.t3)
          .truncate()
          .child(second ?? "")
      );
  }

  descriptionText(picked, rows) {
    if (this.store.refusal) return this.store.refusal;
    if (picked.length > 1) return describeSelection(picked);
    return describeRow(this.selectedRow(rows));
  }

  confirmLayer(t, f) {
    const handlers = {
      onChoose: (choice, cx) => this.resolveConfirm(choice, cx),
      onHover: (index, cx) => {
        if (this.confirm.state.index === index) return;
        this.confirm = { ...this.confirm, state: { index } };
        cx.notify();
      },
    };
    return confirmBox(
      t,
      f,
      this.confirm.spec,
      this.confirm.state,
      handlers,
      this.host.config.pokecodeDir,
      boxWidth(this.size?.width)
    );
  }

  render(_cx) {
    const t = this.host.look.tokens();
    const f = fontsOf(this.host);
    const repos = this.store.repos();
    const pockets = this.pockets();
    const rows = this.rows();
    const marks = this.marks(rows);
    const picked = this.selectedRows(rows);
    const strip = this.actionStrip(t, f, picked);
    const commit = this.commitBox(t, f, this.currentTarget(), pockets);
    return v_flex()
      .id("scm")
      .size_full()
      .min_h(0)
      .relative()
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.onKey(event, cx))
      .on_size_change((size, cx) => this.onSize(size, cx))
      .on_mouse_down("left", () => this.handle.focus())
      .child(
        headerBand(
          t,
          "Source Control",
          PAGE_HINTS,
          this.headerButtons(t, f),
          f,
          0,
          this.headerFit()
        )
      )
      .child(this.toolbar(t, f, repos, marks.keys.size))
      .child(this.pocketStrip(t, f, pockets, validPocket(pockets, this.pocket)))
      .when(commit !== null, (el) => el.child(commit))
      .child(this.list(t, f, rows, marks))
      .when(strip !== null, (el) => el.child(strip))
      .child(this.description(t, f, this.descriptionText(picked, rows)))
      .when(this.confirm !== null, (el) => el.child(this.confirmLayer(t, f)));
  }
}
