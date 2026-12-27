import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking } from "herdr";
import { exec } from "../../shared/lib/io/commands.js";
import { pulsing } from "../../shared/ui/pulse.js";
import iconMap from "./iconmap.js";
import { iconPath, pickIcon } from "./iconpick.js";
import { cursor, emptyText, headerBand, pressed, typed } from "./chrome.js";
import { highlightRuns } from "./fuzzy.js";
import { withAlpha } from "./theme.js";
import {
  FileIndex,
  VISIBLE_ROWS,
  applyKey,
  counterText,
  emptyMessage,
  initialState,
  openRequest,
  scrollRows,
  scrollThumb,
  searchFiles,
  typeInto,
  visibleRows,
} from "./palettemodel.js";

export const HINTS = [
  { keys: "⏎", label: "Open" },
  { keys: "⌘⏎", label: "To the side" },
  { keys: "↑ ↓", label: "Move" },
  { keys: "esc", label: "Close" },
];

const WIDTH = 560;
const PALETTE_RADIUS = 12;
const ROW_HEIGHT = 30;
const QUERY_HEIGHT = 44;
const EMPTY_HEIGHT = 96;
const FOCUS_DELAY_MS = 80;
const CARET_FADE = { from: 0.15, to: 1, period: 1000 };
const SHARED_INDEX = new FileIndex({ exec });

function runElements(items, style) {
  return items.map((run) => {
    let color = style.color;
    let weight = style.weight;
    if (run.hit) {
      color = style.hitColor;
      weight = style.hitWeight;
    }
    return typed(div(), style.family, style.size, color)
      .font_weight(weight)
      .whitespace_nowrap()
      .child(run.text);
  });
}

function nameCell(t, f, items) {
  const style = {
    family: f.body,
    size: 12.5,
    color: t.t1,
    weight: 500,
    hitColor: t.blue,
    hitWeight: 700,
  };
  return h_flex().flex_none().items_center().children(runElements(items, style));
}

function dirCell(t, f, items) {
  const style = {
    family: f.mono,
    size: 11,
    color: t.t3,
    weight: 400,
    hitColor: t.blue,
    hitWeight: 600,
  };
  return h_flex()
    .flex_1()
    .min_w(0)
    .items_center()
    .overflow_hidden()
    .children(runElements(items, style));
}

function repoChip(t, f, name) {
  return div()
    .flex_none()
    .max_w(120)
    .h(16)
    .px(5)
    .flex()
    .items_center()
    .overflow_hidden()
    .rounded(4)
    .bg(t.raise2)
    .child(typed(div(), f.body, 11, t.t2).whitespace_nowrap().truncate().child(name));
}

export default class Palette extends View {
  init(props, cx) {
    this.host = props.host;
    this.index = props.index ?? SHARED_INDEX;
    this.recent = props.recent ?? [];
    this.state = initialState();
    this.results = { total: 0, rows: [] };
    this.resultsKey = null;
    this.wheel = 0;
    this.handle = cx.focus_handle();
    if (checking()) return;
    this.handle.focus();
    cx.spawn((task) => this.load(task));
    cx.timer.after(FOCUS_DELAY_MS, () => this.handle.focus());
  }

  repos() {
    return this.host.store.repos().filter((repo) => !repo.missing);
  }

  async load(task) {
    await this.index.sync(this.repos(), () => task.notify());
    task.notify();
  }

  searched(repos) {
    const view = this.index.view(repos);
    const key = `${view.key}|${this.state.query}`;
    if (this.resultsKey === key) return this.results;
    this.resultsKey = key;
    this.results = searchFiles(view, this.state.query, this.recent);
    return this.results;
  }

  pick(index, side) {
    const row = this.results.rows[index];
    if (row === undefined) return;
    this.host.closePalette();
    this.host.open(openRequest(row.entry, side, this.host.config));
  }

  act(action, cx) {
    if (action === null) return;
    if (action.type === "close") this.host.closePalette();
    if (action.type === "open") this.pick(this.state.at, action.side);
    if (action.type === "paste") this.state = typeInto(this.state, cx.read_from_clipboard() ?? "");
  }

  onKey(event, cx) {
    const outcome = applyKey(this.state, event, this.results.rows.length);
    if (!outcome.handled) return;
    cx.stop_propagation();
    this.state = outcome.state;
    this.act(outcome.action, cx);
    cx.notify();
  }

  onWheel(event, cx) {
    cx.stop_propagation();
    this.wheel -= event.delta.y;
    const steps = Math.trunc(this.wheel / ROW_HEIGHT);
    if (steps === 0) return;
    this.wheel -= steps * ROW_HEIGHT;
    this.state = scrollRows(this.state, steps, this.results.rows.length);
    cx.notify();
  }

  renderQuery(t, f) {
    const caret = div()
      .w(1)
      .h(16)
      .flex_none()
      .bg(t.blue)
      .when(!this.host.reduceMotion(), (el) => pulsing(el, CARET_FADE));
    const field = h_flex()
      .id("palette-query")
      .flex_1()
      .h(28)
      .px(10)
      .gap(1)
      .items_center()
      .overflow_hidden()
      .rounded(8)
      .bg(t.input)
      .border(1)
      .border_color(t.ring);
    if (this.state.query === "")
      return field
        .child(caret)
        .child(typed(div(), f.body, 13, t.t3).whitespace_nowrap().child("Type to find a file"));
    return field
      .child(typed(div(), f.mono, 13, t.t1).whitespace_nowrap().child(this.state.query))
      .child(caret);
  }

  renderRow(t, f, row, index, multiple) {
    const selected = index === this.state.at;
    const { entry } = row;
    const runs = highlightRuns(entry.path, row.positions);
    const icon = iconPath(pickIcon(entry.path, "file", false, iconMap), iconMap);
    const line = h_flex()
      .id(`palette-row-${index}`)
      .h(ROW_HEIGHT)
      .w_full()
      .flex_none()
      .px(8)
      .gap(8)
      .items_center()
      .rounded(8)
      .border(1)
      .border_color(withAlpha(t.hairline, 0))
      .cursor_pointer()
      .when(selected, (el) => el.bg(t.selected).border_color(t.selectedRing))
      .when(!selected, (el) => el.hover((s) => s.bg(t.hover)))
      .on_mouse_down(
        "left",
        pressed((event) => this.pick(index, event.modifiers.platform))
      );
    if (selected) line.child(cursor(t, this.host.config.pokecodeDir, !this.host.reduceMotion()));
    if (!selected) line.child(div().w(11).flex_none());
    line
      .child(image(icon).w(16).h(16).flex_none())
      .child(nameCell(t, f, runs.name))
      .child(dirCell(t, f, runs.dir));
    if (multiple) line.child(repoChip(t, f, entry.repoName));
    return line;
  }

  renderList(t, f, results, multiple) {
    const shown = visibleRows(this.state, results.rows);
    const track = Math.min(results.rows.length, VISIBLE_ROWS) * ROW_HEIGHT;
    const thumb = scrollThumb(this.state, results.rows.length, track);
    const list = v_flex()
      .id("palette-list")
      .relative()
      .w_full()
      .p(4)
      .on_scroll_wheel((event, cx) => this.onWheel(event, cx))
      .children(
        shown.map((row, offset) => this.renderRow(t, f, row, this.state.top + offset, multiple))
      );
    if (thumb !== null)
      list.child(
        div()
          .absolute()
          .right(2)
          .top(4 + thumb.top)
          .w(3)
          .h(thumb.height)
          .rounded(2)
          .bg(t.ring)
      );
    return list;
  }

  renderBody(t, f, repos, results) {
    const message = emptyMessage({
      repos,
      loading: this.index.loading(repos),
      errors: this.index.errors(repos),
      query: this.state.query,
      total: results.total,
    });
    if (message !== null)
      return div()
        .h(EMPTY_HEIGHT)
        .w_full()
        .child(emptyText(t, f, message));
    return this.renderList(t, f, results, repos.length > 1);
  }

  render(_cx) {
    const t = this.host.look.tokens();
    const f = this.host.look.fonts();
    const repos = this.repos();
    const results = this.searched(repos);
    const count = typed(div(), f.mono, 11, t.t3)
      .flex_none()
      .child(counterText(this.state, results.rows.length, results.total));
    return v_flex()
      .id("palette")
      .track_focus(this.handle)
      .w(WIDTH)
      .max_w_full()
      .overflow_hidden()
      .rounded(PALETTE_RADIUS)
      .bg(t.glassPill)
      .border(1)
      .border_color(t.keyline)
      .shadow_lg()
      .on_key_down((event, cx) => this.onKey(event, cx))
      .on_mouse_down(
        "left",
        pressed(() => this.handle.focus())
      )
      .on_mouse_down_out(() => this.host.closePalette())
      .child(headerBand(t, "Go to file", [], [count], f, PALETTE_RADIUS - 1))
      .child(
        h_flex()
          .h(QUERY_HEIGHT)
          .w_full()
          .flex_none()
          .px(10)
          .items_center()
          .border_b(1)
          .border_color(t.hairline)
          .child(this.renderQuery(t, f))
      )
      .child(this.renderBody(t, f, repos, results));
  }
}
