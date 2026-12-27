import { View, div } from "gpui-kit";
import { Scrollbar, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { exec } from "../../shared/lib/io/commands.js";
import { headerBand, typed } from "./chrome.js";
import { parseUnifiedDiff } from "./diffmodel.js";
import { editorArgv, editorFallbackArgv } from "./media.js";
import { chipButton, fontsOf } from "./scmui.js";
import { followLifecycle, registerClose } from "./lifecycle.js";

export const HINTS = [
  { keys: "o", label: "Open file" },
  { keys: "e", label: "VS Code" },
];

export const ROW_HEIGHT = 20;
export const CHAR_WIDTH = 7.4;
export const GUTTER = 44;
export const MIN_WIDTH = 320;

const SIDE_TITLES = {
  staged: "Staged changes",
  unstaged: "Changes",
  untracked: "New file",
  commit: "Commit",
};
const MESSAGES = {
  loading: "Loading diff…",
  empty: "No differences to show",
  unknown: "This file is not in a known repository",
};
const LOADING = { state: "loading", rows: [], width: MIN_WIDTH, truncated: false, error: null };
const FAILED = { state: "error", rows: [], width: MIN_WIDTH, truncated: false, error: null };
const SIGNS = { add: "+", del: "−", context: " ", hunk: "", note: "", binary: "" };

export function sideTitle(side, rev) {
  const title = SIDE_TITLES[side] ?? "Diff";
  if (side === "commit" && typeof rev === "string") return `${title} ${rev.slice(0, 7)}`;
  return title;
}

export function relativeTo(repo, path) {
  for (const root of [repo.root, repo.realRoot]) {
    if (typeof root === "string" && path.startsWith(`${root}/`)) return path.slice(root.length + 1);
  }
  return null;
}

export function diffWidth(rows) {
  const longest = rows.reduce((max, row) => Math.max(max, row.text.length), 0);
  return Math.max(MIN_WIDTH, Math.round(longest * CHAR_WIDTH) + 2 * GUTTER + 40);
}

export function countChanges(rows) {
  return {
    add: rows.filter((row) => row.kind === "add").length,
    del: rows.filter((row) => row.kind === "del").length,
  };
}

function shown(row) {
  if (row.clipped) return `${row.text}… (line truncated)`;
  return row.text;
}

function diffRow(t, row) {
  const number = (value) =>
    typed(div(), null, 12, t.t3)
      .w(GUTTER)
      .flex_none()
      .text_right()
      .child(value === null ? "" : String(value));
  if (row.kind === "hunk") {
    return h_flex()
      .w_full()
      .h(ROW_HEIGHT)
      .flex_none()
      .px(12)
      .bg(t.raise)
      .text_color(t.t3)
      .child(shown(row));
  }
  const fill = { add: t.diffAdd, del: t.diffDel }[row.kind];
  return h_flex()
    .w_full()
    .h(ROW_HEIGHT)
    .flex_none()
    .gap(8)
    .when(fill !== undefined, (el) => el.bg(fill))
    .child(number(row.oldNo))
    .child(number(row.newNo))
    .child(div().w(10).flex_none().text_color(t.t3).child(SIGNS[row.kind]))
    .child(
      div()
        .flex_1()
        .min_w(0)
        .whitespace_nowrap()
        .text_color(row.kind === "context" ? t.readingT2 : t.readingT1)
        .child(shown(row))
    );
}

export default class DiffPanel extends View {
  init(props, cx) {
    this.cx = cx;
    this.host = props.host;
    registerClose(this.host, props.key, this, cx);
    this.request = props.request;
    this.focused = props.focused === true;
    this.store = this.host.store;
    this.handle = cx.focus_handle();
    this.data = LOADING;
    this.lastText = null;
    this.loadId = 0;
    this.lastFiles = null;
    this.unsubscribe = this.store.subscribe(this, cx);
    this.load();
  }

  update(props) {
    const next = props.request;
    const changed = this.differs(next);
    this.host = props.host;
    this.request = next;
    const was = this.focused;
    this.focused = props.focused === true;
    if (this.focused && !was) this.handle.focus();
    followLifecycle(this, props);
    if (!changed) return;
    this.lastText = null;
    this.load();
  }

  dispose() {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  differs(next) {
    const now = this.request;
    return (
      now.path !== next.path ||
      now.side !== next.side ||
      now.rev !== next.rev ||
      now.repoId !== next.repoId
    );
  }

  storeChanged(_cx) {
    const repo = this.repo();
    if (repo === null || repo.files === this.lastFiles) return;
    this.lastFiles = repo.files;
    this.load();
  }

  repo() {
    return this.store.repoById(this.request.repoId) ?? this.store.repoOf(this.request.path);
  }

  relativePath() {
    const repo = this.repo();
    if (repo === null) return null;
    return relativeTo(repo, this.request.path);
  }

  load() {
    this.loadId += 1;
    const id = this.loadId;
    this.cx.spawn(async (task) => {
      const next = await this.fetch();
      if (id !== this.loadId || next === null) return;
      this.data = next;
      task.notify();
    });
  }

  async fetch() {
    const repo = this.repo();
    const relative = this.relativePath();
    if (repo === null && this.store.repos().length === 0) return LOADING;
    if (repo === null || relative === null) return { ...FAILED, error: MESSAGES.unknown };
    this.lastFiles = repo.files;
    const result = await this.store.git.diff(repo, relative, this.request.side, this.request.rev);
    if (!result.ok) return { ...FAILED, error: result.error };
    if (result.text === this.lastText && this.data.state === "ready") return null;
    this.lastText = result.text;
    const parsed = parseUnifiedDiff(result.text);
    return {
      state: "ready",
      rows: parsed.rows,
      width: diffWidth(parsed.rows),
      truncated: parsed.truncated,
      error: null,
    };
  }

  openFile() {
    const repo = this.repo();
    this.host.open({
      kind: "code",
      path: this.request.path,
      repoId: repo?.id ?? null,
      side: null,
      rev: null,
      line: null,
      col: null,
      preview: false,
      split: null,
    });
  }

  async openExternal(cx) {
    const argv = editorArgv(this.request.path);
    const first = await exec(argv[0], argv.slice(1)).catch(() => ({ code: -1 }));
    if (first.code === 0) return;
    const fallback = editorFallbackArgv(this.request.path);
    const second = await exec(fallback[0], fallback.slice(1)).catch(() => ({ code: -1 }));
    if (second.code !== 0) this.host.say?.("Could not open Visual Studio Code.");
    cx.notify();
  }

  onKey(event, cx) {
    if (event.modifiers?.platform || event.modifiers?.control || event.modifiers?.alt) return;
    if (event.key === "o") this.openFile();
    if (event.key === "e") cx.spawn((task) => this.openExternal(task));
    if (event.key === "o" || event.key === "e") cx.stop_propagation();
  }

  controls(t, f) {
    return [
      chipButton(t, f, { id: "open-file", label: "Open file", onPress: () => this.openFile() }),
      chipButton(t, f, {
        id: "open-code",
        label: "VS Code",
        onPress: (_event, cx) => cx.spawn((task) => this.openExternal(task)),
      }),
    ];
  }

  pathRow(t, f) {
    const { rows } = this.data;
    const { add, del } = countChanges(rows);
    return h_flex()
      .id("diff-path")
      .w_full()
      .h(28)
      .flex_none()
      .px(12)
      .gap(10)
      .items_center()
      .border_b(1)
      .border_color(t.hairline)
      .child(typed(div(), f.mono, 12, t.t1).flex_1().min_w(0).truncate().child(this.request.path))
      .when(rows.length > 0, (el) =>
        el
          .child(typed(div(), f.mono, 11, t.mint).flex_none().child(`+${add}`))
          .child(typed(div(), f.mono, 11, t.red).flex_none().child(`−${del}`))
      );
  }

  message(t, f, text) {
    return div()
      .size_full()
      .flex()
      .items_center()
      .justify_center()
      .px(24)
      .child(typed(div(), f.body, 13, t.t3).child(text));
  }

  body(t, f) {
    const { state, rows, width, error, truncated } = this.data;
    if (state === "loading") return this.message(t, f, MESSAGES.loading);
    if (state === "error") return this.message(t, f, error);
    if (rows.length === 0) return this.message(t, f, MESSAGES.empty);
    return v_flex()
      .size_full()
      .child(
        div()
          .flex_1()
          .min_h(0)
          .relative()
          .when(f.mono !== null, (el) => el.font_family(f.mono))
          .text_size(12)
          .child(
            div()
              .id("diff-x")
              .size_full()
              .overflow_x_scrollbar()
              .child(
                div()
                  .w_full()
                  .min_w(width)
                  .h_full()
                  .child(
                    v_virtual_list(
                      "diff-rows",
                      rows.length,
                      ROW_HEIGHT,
                      (index) => String(index),
                      (range) => rows.slice(range.start, range.end).map((row) => diffRow(t, row))
                    ).size_full()
                  )
              )
          )
          .child(
            Scrollbar.vertical("diff-rows")
              .viewport_from_layout()
              .absolute()
              .left(0)
              .top(0)
              .right(0)
              .bottom(0)
          )
      )
      .when(truncated, (el) =>
        el.child(
          typed(div(), f.body, 11.5, t.t3)
            .px(12)
            .py(4)
            .child("Showing the first rows of a large diff")
        )
      );
  }

  render(_cx) {
    const t = this.host.look.tokens();
    const f = fontsOf(this.host);
    return v_flex()
      .id("diff-panel")
      .size_full()
      .min_h(0)
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.onKey(event, cx))
      .on_mouse_down("left", () => this.handle.focus())
      .child(
        headerBand(t, sideTitle(this.request.side, this.request.rev), [], this.controls(t, f), f)
      )
      .child(this.pathRow(t, f))
      .child(div().flex_1().min_h(0).w_full().child(this.body(t, f)));
  }
}
