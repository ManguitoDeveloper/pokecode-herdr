import { PathBuilder, View, div } from "gpui-kit";
import { Scrollbar, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { spriteIn } from "../../shared/assets/assets.js";
import { cursor, emptyText, headerBand, pocketChips, textButton, typed } from "./chrome.js";
import { ago, listAction, selectionAfter } from "./ghmodel.js";
import iconMap from "./iconmap.js";
import { followLifecycle, registerClose } from "./lifecycle.js";
import { iconPath, pickIcon } from "./iconpick.js";
import {
  formatWhen,
  graphEntries,
  graphWidth,
  isoOf,
  laneX,
  logSignature,
  refChips,
  shortHash,
  strokeCommands,
} from "./lanes.js";
import { STATUS_TOKEN, nextPocket, openRequest, pocketsOf } from "./scmmodel.js";
import { chipButton, fontsOf, iconImage, pressable } from "./scmui.js";
import { plural } from "./viewerkit.js";

export const HINTS = [
  { keys: "↑ ↓", label: "Move" },
  { keys: "⏎", label: "Open" },
  { keys: "⌘C", label: "Copy hash" },
  { keys: "[ ]", label: "Pockets" },
  { keys: "R", label: "Refresh" },
];

export const LANE_TOKENS = [
  "tierBlue",
  "tierGreen",
  "tierBronze",
  "cyan",
  "tierGold",
  "krab",
  "tierSilver",
  "mint",
];
export const ROW_HEIGHT = 28;
export const DETAIL_HEIGHT = 244;
export const LOG_COUNT = 300;
export const FILE_ROWS = 200;
export const DETAIL_CACHE = 200;
export const GEOMETRY = { laneWidth: 14, left: 8, maxLanes: 10, rowHeight: ROW_HEIGHT, overlap: 1 };

const PAGE_HINTS = [{ keys: "[ ]", label: "Pockets" }];
const LINE_WIDTH = 2;
const DASH = [3, 3];
const NODE_SIZE = 8;
const MERGE_SIZE = 10;
const REF_TOKENS = { head: "blue", branch: "tierGreen", remote: "tierSilver", tag: "tierGold" };
const MESSAGES = {
  loading: "Loading history…",
  noRepos: "Loading repositories…",
  noPocket: "No repository to show",
  empty: "No commits yet",
  files: "Loading files…",
  merge: "A merge commit has no file list of its own",
  none: "No files changed",
  more: "More files are not shown",
};

const PATH_OPS = {
  M: (path, [x, y]) => path.move_to(x, y),
  L: (path, [x, y]) => path.line_to(x, y),
  C: (path, [x, y, ax, ay, bx, by]) => path.cubic_bezier_to(x, y, ax, ay, bx, by),
};

const ACTION_HANDLERS = {
  prev: (view, cx) => view.move("prev", cx),
  next: (view, cx) => view.move("next", cx),
  first: (view, cx) => view.move("first", cx),
  last: (view, cx) => view.move("last", cx),
  open: (view, cx) => view.openSelected(cx),
  copy: (view, cx) => view.copySelected(cx),
  refresh: (view, cx) => view.refresh(cx),
  pocketPrev: (view, cx) => view.stepPocket(-1, cx),
  pocketNext: (view, cx) => view.stepPocket(1, cx),
};

const EMPTY_LOG = {
  state: "loading",
  commits: [],
  entries: [],
  width: 1,
  truncated: false,
  error: null,
  signature: "",
  dirty: false,
  files: null,
  strokes: new Map(),
};

export function commitFileRequest(repo, hash, file, preview = true) {
  return { ...openRequest(repo, file, preview), side: "commit", rev: hash };
}

export function strokeParts(row) {
  const groups = new Map();
  for (const segment of row.segments) {
    const key = `${segment.color}:${segment.dashed}`;
    const group = groups.get(key) ?? { color: segment.color, dashed: segment.dashed, segments: [] };
    group.segments.push(segment);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function buildPath(group) {
  const path = PathBuilder.stroke(LINE_WIDTH);
  for (const segment of group.segments) {
    for (const [op, ...numbers] of strokeCommands(segment, GEOMETRY)) PATH_OPS[op](path, numbers);
  }
  if (group.dashed) path.dash_array(DASH);
  return path.build();
}

function laneColor(t, color) {
  return t[LANE_TOKENS[color % LANE_TOKENS.length]];
}

function nodeSize(row) {
  if (row.merge || row.kind === "uncommitted") return MERGE_SIZE;
  return NODE_SIZE;
}

function nodeView(t, row) {
  const size = nodeSize(row);
  const color = laneColor(t, row.color);
  const dot = div()
    .absolute()
    .left(laneX(row.lane, GEOMETRY) - size / 2)
    .top((ROW_HEIGHT - size) / 2)
    .w(size)
    .h(size)
    .rounded(size / 2);
  if (row.kind === "uncommitted") return dot.border(2).border_color(color).border_dashed();
  if (row.merge) return dot.bg(color).border(2).border_color(t.t1);
  return dot.bg(color);
}

function chipView(t, f, chip) {
  return typed(div(), f.mono, 10.5, t.onAccent)
    .h(16)
    .px(5)
    .flex_none()
    .max_w(120)
    .truncate()
    .flex()
    .items_center()
    .rounded(4)
    .bg(t[REF_TOKENS[chip.kind]])
    .child(chip.name);
}

function moreChip(t, f, count) {
  return typed(div(), f.mono, 10.5, t.t2)
    .h(16)
    .px(5)
    .flex_none()
    .flex()
    .items_center()
    .rounded(4)
    .bg(t.raise2)
    .child(`+${count}`);
}

function chipsView(t, f, refs, limit) {
  const { shown, more } = refChips(refs, limit);
  return h_flex()
    .gap(4)
    .flex_none()
    .items_center()
    .children(shown.map((chip) => chipView(t, f, chip)))
    .when(more > 0, (el) => el.child(moreChip(t, f, more)));
}

function parentsLabel(commit) {
  if (commit.parents.length > 1) return "PARENTS";
  return "PARENT";
}

export default class GraphPanel extends View {
  init(props, cx) {
    this.cx = cx;
    this.host = props.host;
    registerClose(this.host, props.key, this, cx);
    this.request = props.request ?? {};
    this.focused = props.focused === true;
    this.store = this.host.store;
    this.handle = cx.focus_handle();
    this.scrolls = new Map();
    this.pocket = null;
    this.logs = new Map();
    this.loadIds = new Map();
    this.details = new Map();
    this.picks = new Map();
    this.unsubscribe = this.store.subscribe(this, cx);
    this.settle();
  }

  update(props) {
    const was = this.focused;
    const next = props.request ?? {};
    const moved = next.repoId !== this.request.repoId;
    this.host = props.host;
    this.request = next;
    this.focused = props.focused === true;
    if (this.focused && !was) this.handle.focus();
    followLifecycle(this, props);
    if (!moved) return;
    this.pocket = null;
    this.settle();
  }

  async close(_cx) {
    this.unsubscribe?.();
    for (const handle of this.scrolls.values()) handle.release();
  }

  storeChanged(cx) {
    this.settle();
    cx.notify();
  }

  pockets() {
    return pocketsOf(this.store.repos())
      .slice(1)
      .filter((pocket) => !pocket.repo.missing);
  }

  initialPocket(pockets) {
    const asked = this.store.repoById(this.request.repoId);
    const parent = asked?.parentId ?? asked?.id;
    if (pockets.some((pocket) => pocket.id === parent)) return parent;
    return pockets[0].id;
  }

  currentRepo() {
    return this.pockets().find((pocket) => pocket.id === this.pocket)?.repo ?? null;
  }

  settle() {
    const pockets = this.pockets();
    if (pockets.length === 0) return;
    if (!pockets.some((pocket) => pocket.id === this.pocket))
      this.pocket = this.initialPocket(pockets);
    const repo = pockets.find((pocket) => pocket.id === this.pocket).repo;
    if (!this.scrolls.has(repo.id)) this.scrolls.set(repo.id, VirtualListScrollHandle.new());
    const log = this.logs.get(repo.id);
    if (log === undefined || log.files !== repo.files) this.load(repo);
    this.ensureDetail(repo);
  }

  load(repo) {
    const previous = this.logs.get(repo.id) ?? EMPTY_LOG;
    const id = (this.loadIds.get(repo.id) ?? 0) + 1;
    this.loadIds.set(repo.id, id);
    this.logs.set(repo.id, { ...previous, files: repo.files });
    this.cx.spawn(async (task) => {
      const result = await this.store.git.log(repo, LOG_COUNT);
      if (this.loadIds.get(repo.id) !== id) return;
      this.logs.set(repo.id, this.settled(repo, previous, result));
      this.ensureDetail(repo);
      task.notify();
    });
  }

  settled(repo, previous, result) {
    if (!result.ok) return { ...EMPTY_LOG, state: "error", error: result.error, files: repo.files };
    const signature = logSignature(result.commits);
    const dirty = repo.files.length > 0;
    if (
      previous.state === "ready" &&
      previous.signature === signature &&
      previous.dirty === dirty
    ) {
      return { ...previous, files: repo.files, truncated: result.truncated };
    }
    const { entries, width } = graphEntries(result.commits, { dirty });
    return {
      state: "ready",
      commits: result.commits,
      entries,
      width,
      truncated: result.truncated,
      error: null,
      signature,
      dirty,
      files: repo.files,
      strokes: new Map(),
    };
  }

  selectedKey(repo, log) {
    const picked = this.picks.get(repo.id);
    if (picked !== undefined && log.entries.some((entry) => entry.id === picked)) return picked;
    return log.entries.find((entry) => entry.commit !== null)?.id ?? null;
  }

  selectedEntry(repo, log) {
    const key = this.selectedKey(repo, log);
    return log.entries.find((entry) => entry.id === key) ?? null;
  }

  detailKey(repo, hash) {
    return `${repo.id}:${hash}`;
  }

  ensureDetail(repo) {
    const log = this.logs.get(repo.id);
    if (log === undefined || log.state !== "ready") return;
    const hash = this.selectedEntry(repo, log)?.commit?.hash;
    if (hash === undefined) return;
    const key = this.detailKey(repo, hash);
    if (this.details.has(key)) return;
    if (this.details.size >= DETAIL_CACHE) this.details.delete(this.details.keys().next().value);
    this.details.set(key, { state: "loading", files: [], truncated: false, error: null });
    this.cx.spawn(async (task) => {
      const result = await this.store.git.commitFiles(repo, hash);
      let next = { state: "error", files: [], truncated: false, error: result.error };
      if (result.ok)
        next = { state: "ready", files: result.files, truncated: result.truncated, error: null };
      this.details.set(key, next);
      task.notify();
    });
  }

  readyLog() {
    const repo = this.currentRepo();
    const log = this.logs.get(repo?.id);
    if (log === undefined || log.state !== "ready") return null;
    return { repo, log };
  }

  choose(key, cx) {
    const ready = this.readyLog();
    if (ready === null) return;
    this.picks.set(ready.repo.id, key);
    this.ensureDetail(ready.repo);
    const index = ready.log.entries.findIndex((entry) => entry.id === key);
    if (index >= 0) this.scrolls.get(ready.repo.id).scroll_to_item(index);
    cx.notify();
  }

  pick(key, cx) {
    this.handle.focus();
    this.choose(key, cx);
  }

  move(action, cx) {
    const ready = this.readyLog();
    if (ready === null) return;
    const next = selectionAfter(ready.log.entries, this.selectedKey(ready.repo, ready.log), action);
    if (next !== null) this.choose(next, cx);
  }

  stepPocket(step, cx) {
    const pockets = this.pockets();
    if (pockets.length === 0) return;
    this.pocket = nextPocket(pockets, this.pocket, step);
    this.settle();
    cx.notify();
  }

  refresh(cx) {
    const repo = this.currentRepo();
    if (repo === null) return;
    this.store.refresh(repo.id);
    this.load(repo);
    cx.notify();
  }

  openSource() {
    this.host.open({ kind: "view", view: "scm" });
  }

  openFile(repo, hash, file, preview) {
    this.host.open(commitFileRequest(repo, hash, file, preview));
  }

  pressFile(repo, hash, file, event, cx) {
    this.handle.focus();
    this.openFile(repo, hash, file, event.click_count < 2);
    cx.stop_propagation();
  }

  openSelected(_cx) {
    const ready = this.readyLog();
    if (ready === null) return;
    const entry = this.selectedEntry(ready.repo, ready.log);
    if (entry === null) return;
    if (entry.commit === null) {
      this.openSource();
      return;
    }
    const file = this.details.get(this.detailKey(ready.repo, entry.commit.hash))?.files[0];
    if (file !== undefined) this.openFile(ready.repo, entry.commit.hash, file, false);
  }

  copySelected(cx) {
    const ready = this.readyLog();
    if (ready === null) return;
    const hash = this.selectedEntry(ready.repo, ready.log)?.commit?.hash;
    if (hash === undefined) return;
    cx.write_to_clipboard(hash);
    this.host.say?.(`Copied ${shortHash(hash)}`);
  }

  onKey(event, cx) {
    const action = listAction(event);
    if (action === null) return;
    ACTION_HANDLERS[action](this, cx);
    cx.stop_propagation();
  }

  speciesIcon(repo) {
    if (repo.species === null) return undefined;
    return spriteIn(this.host.config.pokecodeDir, `${repo.species}/icon@half.png`);
  }

  strokesOf(log, row) {
    let parts = log.strokes.get(row.index);
    if (parts === undefined) {
      parts = strokeParts(row).map((group) => ({ color: group.color, path: buildPath(group) }));
      log.strokes.set(row.index, parts);
    }
    return parts;
  }

  graphColumn(t, log, row) {
    const width = graphWidth(log.width, GEOMETRY);
    return div()
      .relative()
      .w(width)
      .h(ROW_HEIGHT)
      .flex_none()
      .children(
        this.strokesOf(log, row).map((part) =>
          window
            .paint_path(part.path, laneColor(t, part.color))
            .absolute()
            .left(0)
            .top(-GEOMETRY.overlap)
            .w(width)
            .h(ROW_HEIGHT + 2 * GEOMETRY.overlap)
        )
      )
      .child(nodeView(t, row));
  }

  commitCells(t, f, commit, now) {
    const cells = [];
    if (commit.refs.length > 0) cells.push(chipsView(t, f, commit.refs, 3));
    cells.push(
      typed(div(), f.body, 12.5, t.t1).flex_1().min_w(0).truncate().child(commit.subject),
      typed(div(), f.body, 11.5, t.t3).w(90).flex_none().truncate().child(commit.author),
      typed(div(), f.mono, 11, t.t3)
        .w(34)
        .flex_none()
        .text_right()
        .child(ago(isoOf(commit.at), now))
    );
    return cells;
  }

  uncommittedCells(t, f, repo) {
    return [
      typed(div(), f.body, 12.5, t.amber).font_weight(600).flex_none().child("Uncommitted changes"),
      div().flex_1(),
      typed(div(), f.mono, 11, t.t3).flex_none().child(plural(repo.files.length, "file")),
    ];
  }

  rowView(t, f, repo, log, entry, selectedKey, now) {
    const selected = entry.id === selectedKey;
    let cells = this.uncommittedCells(t, f, repo);
    if (entry.commit !== null) cells = this.commitCells(t, f, entry.commit, now);
    const animated = !this.host.look.reduceMotion();
    return h_flex()
      .id(`graph-row-${entry.id}`)
      .h(ROW_HEIGHT)
      .w_full()
      .items_center()
      .gap(6)
      .pl(4)
      .pr(10)
      .rounded(6)
      .border(1)
      .border_color(t.glassChat)
      .when(selected, (el) => el.bg(t.selected).border_color(t.selectedRing))
      .when(!selected, (el) => el.hover((s) => s.bg(t.hover)))
      .child(
        div()
          .w(11)
          .flex_none()
          .when(selected, (el) => el.child(cursor(t, this.host.config.pokecodeDir, animated)))
      )
      .child(this.graphColumn(t, log, entry.row))
      .children(cells);
  }

  list(t, f, repo, log) {
    const { entries } = log;
    const selectedKey = this.selectedKey(repo, log);
    const now = Date.now();
    return div()
      .id("graph-body")
      .relative()
      .flex_1()
      .min_h(0)
      .px(6)
      .child(
        v_virtual_list(
          "graph-rows",
          entries.length,
          ROW_HEIGHT,
          (index) => entries[index].id,
          (range) =>
            entries
              .slice(range.start, range.end)
              .map((entry) => this.rowView(t, f, repo, log, entry, selectedKey, now))
        )
          .size_full()
          .track_scroll(this.scrolls.get(repo.id))
          .on_item_click((key, cx) => this.pick(key, cx))
      )
      .child(Scrollbar.vertical("graph-rows").absolute().inset_0());
  }

  fileRow(t, f, repo, hash, file, index) {
    const icon = iconPath(pickIcon(file.path, "file", false, iconMap), iconMap);
    const slash = file.path.lastIndexOf("/");
    let dir = "";
    if (slash > 0) dir = file.path.slice(0, slash);
    if (file.origPath !== null) dir = `← ${file.origPath}`;
    return h_flex()
      .id(`graph-file-${index}`)
      .h(24)
      .w_full()
      .flex_none()
      .px(6)
      .gap(6)
      .items_center()
      .rounded(5)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (event, cx) => this.pressFile(repo, hash, file, event, cx))
      .child(
        typed(div(), f.mono, 11.5, t[STATUS_TOKEN[file.status] ?? "t2"])
          .w(12)
          .flex_none()
          .child(file.status)
      )
      .when(icon !== null, (el) => el.child(iconImage(icon, 14)))
      .child(
        typed(div(), f.body, 12.5, t.t1)
          .flex_none()
          .max_w_full()
          .truncate()
          .child(file.path.slice(slash + 1))
      )
      .child(typed(div(), f.body, 11.5, t.t3).min_w(0).truncate().child(dir));
  }

  filesBody(t, f, repo, commit, detail) {
    const message = (text, color) => typed(div(), f.body, 12, color).py(4).child(text);
    if (detail === undefined || detail.state === "loading") return message(MESSAGES.files, t.t3);
    if (detail.state === "error") return message(detail.error, t.red);
    if (detail.files.length === 0 && commit.parents.length > 1)
      return message(MESSAGES.merge, t.t3);
    if (detail.files.length === 0) return message(MESSAGES.none, t.t3);
    const shown = detail.files.slice(0, FILE_ROWS);
    return v_flex()
      .id("graph-files")
      .absolute()
      .left(0)
      .top(0)
      .right(0)
      .bottom(0)
      .gap(1)
      .overflow_y_scroll()
      .children(shown.map((file, index) => this.fileRow(t, f, repo, commit.hash, file, index)))
      .when(detail.files.length > shown.length || detail.truncated, (el) =>
        el.child(typed(div(), f.body, 11.5, t.t3).px(6).py(4).child(MESSAGES.more))
      );
  }

  parentLink(t, f, log, hash) {
    const text = typed(div(), f.mono, 11.5, t.t2).px(4).rounded(4).child(shortHash(hash));
    if (!log.entries.some((entry) => entry.id === hash)) return text;
    return pressable(
      text.id(`graph-parent-${hash}`).hover((s) => s.bg(t.raise2)),
      (_event, cx) => this.choose(hash, cx)
    );
  }

  commitHead(t, f, log, commit) {
    return v_flex()
      .gap(4)
      .child(typed(div(), f.body, 13.5, t.t1).font_weight(600).truncate().child(commit.subject))
      .child(
        h_flex()
          .gap(10)
          .items_center()
          .child(typed(div(), f.mono, 11.5, t.t2).min_w(0).truncate().child(commit.hash))
          .child(typed(div(), f.body, 11.5, t.t3).flex_none().child(commit.author))
          .child(typed(div(), f.mono, 11, t.t3).flex_none().child(formatWhen(commit.at)))
      )
      .when(commit.refs.length > 0, (el) =>
        el.child(chipsView(t, f, commit.refs, commit.refs.length))
      )
      .when(commit.parents.length > 0, (el) =>
        el.child(
          h_flex()
            .gap(6)
            .items_center()
            .child(typed(div(), f.small, 9, t.t3).flex_none().child(parentsLabel(commit)))
            .children(commit.parents.map((hash) => this.parentLink(t, f, log, hash)))
        )
      );
  }

  commitDetail(t, f, repo, log, commit) {
    const detail = this.details.get(this.detailKey(repo, commit.hash));
    const count = detail?.files.length ?? 0;
    return v_flex()
      .id("graph-detail")
      .w_full()
      .h(DETAIL_HEIGHT)
      .flex_none()
      .px(12)
      .py(10)
      .gap(8)
      .bg(t.band)
      .border_t(1)
      .border_color(t.hairline)
      .child(this.commitHead(t, f, log, commit))
      .child(typed(div(), f.small, 9, t.t3).flex_none().child(`FILES · ${count}`))
      .child(
        div()
          .relative()
          .flex_1()
          .min_h(0)
          .child(this.filesBody(t, f, repo, commit, detail))
          .child(Scrollbar.vertical("graph-files").absolute().inset_0())
      );
  }

  uncommittedDetail(t, f, repo) {
    return h_flex()
      .id("graph-detail")
      .w_full()
      .h(56)
      .flex_none()
      .px(12)
      .gap(12)
      .items_center()
      .bg(t.band)
      .border_t(1)
      .border_color(t.hairline)
      .child(
        typed(div(), f.body, 12.5, t.t2)
          .flex_1()
          .min_w(0)
          .truncate()
          .child(`${plural(repo.files.length, "file")} changed since the last commit`)
      )
      .child(
        textButton(t, f, {
          id: "graph-open-scm",
          label: "Open Source Control",
          onPress: () => this.openSource(),
        })
      );
  }

  detailView(t, f, repo, log) {
    const entry = this.selectedEntry(repo, log);
    if (entry === null) return null;
    if (entry.commit === null) return this.uncommittedDetail(t, f, repo);
    return this.commitDetail(t, f, repo, log, entry.commit);
  }

  noteStrip(t, f, text) {
    return typed(div(), f.body, 11.5, t.t3)
      .h(22)
      .w_full()
      .flex_none()
      .px(12)
      .flex()
      .items_center()
      .child(text);
  }

  split(t, f, repo, log) {
    const detail = this.detailView(t, f, repo, log);
    return v_flex()
      .flex_1()
      .min_h(0)
      .child(this.list(t, f, repo, log))
      .when(log.truncated, (el) =>
        el.child(this.noteStrip(t, f, `Showing the latest ${LOG_COUNT} commits`))
      )
      .when(detail !== null, (el) => el.child(detail));
  }

  centered(t, f, text) {
    return div()
      .flex_1()
      .min_h(0)
      .child(emptyText(t, f, text));
  }

  body(t, f, repo) {
    if (repo === null && this.store.repos().length === 0)
      return this.centered(t, f, MESSAGES.noRepos);
    if (repo === null) return this.centered(t, f, MESSAGES.noPocket);
    const log = this.logs.get(repo.id);
    if (log === undefined || log.state === "loading") return this.centered(t, f, MESSAGES.loading);
    if (log.state === "error") return this.centered(t, f, log.error);
    if (log.entries.length === 0) return this.centered(t, f, MESSAGES.empty);
    return this.split(t, f, repo, log);
  }

  pocketStrip(t, f, pockets) {
    const items = pockets.map((pocket) => ({
      id: pocket.id,
      label: pocket.label,
      data: true,
      count: pocket.count,
      icon: this.speciesIcon(pocket.repo),
      onPress: (id, cx) => {
        this.pocket = id;
        this.settle();
        cx.notify();
      },
    }));
    return div()
      .id("graph-pockets")
      .h(40)
      .w_full()
      .flex_none()
      .px(8)
      .flex()
      .items_center()
      .overflow_x_scroll()
      .border_b(1)
      .border_color(t.hairline)
      .child(pocketChips(t, items, this.pocket, f));
  }

  render(_cx) {
    const t = this.host.look.tokens();
    const f = fontsOf(this.host);
    const pockets = this.pockets();
    const refresh = chipButton(t, f, {
      id: "graph-refresh",
      label: "↻",
      onPress: (_event, cx) => this.refresh(cx),
    });
    return v_flex()
      .id("graph")
      .size_full()
      .min_h(0)
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.onKey(event, cx))
      .on_mouse_down("left", () => this.handle.focus())
      .child(headerBand(t, "Git graph", PAGE_HINTS, [refresh], f))
      .when(pockets.length > 0, (el) => el.child(this.pocketStrip(t, f, pockets)))
      .child(this.body(t, f, this.currentRepo()));
  }
}
