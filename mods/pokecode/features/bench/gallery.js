import { View, div, image } from "gpui-kit";
import { Input, InputState, ScrollHandle, h_flex, v_flex } from "gpui-base";
import { appHome, checking, home, shared } from "herdr";
import { exec, watchFolder } from "../../shared/lib/io/commands.js";
import { spritePath } from "../../shared/assets/assets.js";
import { pulsing } from "../../shared/ui/pulse.js";
import { trackText } from "../../shared/ui/text-focus.js";
import { BENCH_CACHE, BENCH_TOOLS } from "./benchmodel.js";
import { MAX_LAUNCH, fileRef, refsOf, revealArgv } from "./refs.js";
import { headerBand, pocketChips, typed } from "./chrome.js";
import { isMenuKey } from "./contextmenu.js";
import { DAY_MS, MEGABYTE, cacheKey } from "./gallerymodel.js";
import * as media from "./media.js";
import {
  emptySelection,
  extendTo,
  focusOnly,
  inOrder,
  pressSelect,
  prune,
  releaseSelect,
  secondarySelect,
  selectAll,
  withFocus,
} from "./selection.js";
import {
  ThumbPool,
  describeErrors,
  loadSources,
  normalizeGallery,
  touchesTop,
} from "./galleryio.js";
import {
  EXTEND_STEPS,
  POCKETS,
  STORAGE_KEY,
  THUMB_SIZE,
  TILE_GAP,
  TILE_HEIGHT,
  TILE_WIDTH,
  actionLabels,
  boxesFor,
  canAttach,
  clampFocus,
  columnsFor,
  commandFor,
  infoOf,
  itemAt,
  locate,
  navigate,
  persisted,
  pocketCounts,
  restore,
  thumbUrl,
} from "./gallerystate.js";
import { followLifecycle } from "./lifecycle.js";
import { LOADING_PULSE } from "./theme.js";

export const HINTS = [
  { keys: "⏎", label: "Open" },
  { keys: "A", label: "Add to chat" },
  { keys: "C", label: "Copy image" },
  { keys: "P", label: "Copy path" },
  { keys: "[ ]", label: "Boxes" },
];

const HAND_IDLE = { file: "idle@half.webp", width: 22, height: 24 };
const HAND_GRAB = { file: "grab@half.webp", width: 24, height: 18 };
const FRAME_PAD = 12;
const FRAME_INSET = FRAME_PAD * 2;
const NOTICE_MS = 1800;
const GRAB_RESET_MS = 1500;
const WATCH_DEBOUNCE_MS = 600;
const WATCH_RETRY_MS = 10000;

const isTile = () => true;

function storage() {
  return globalThis.localStorage ?? null;
}

export default class Gallery extends View {
  init(props, cx) {
    this.cx = cx;
    this.host = props.host;
    this.look = this.host.look;
    this.focused = false;
    const stored = restore(storage()?.getItem(STORAGE_KEY));
    this.source = stored.source;
    this.query = stored.query;
    this.focus = { box: stored.box, index: 0 };
    this.items = [];
    this.sources = [];
    this.boxes = [];
    this.now = Date.now();
    this.loaded = false;
    this.loading = false;
    this.again = false;
    this.visible = false;
    this.columns = columnsFor(null);
    this.grabbing = false;
    this.selection = emptySelection();
    this.pressed = null;
    this.notice = null;
    this.noticeId = 0;
    this.watches = new Set();
    this.watchRun = 0;
    this.config = normalizeGallery(this.host.config?.gallery);
    this.pool = null;
    this.task = null;
    this.filter = InputState.new({ placeholder: "Filter by name", value: this.query });
    this.filter.on("change", (_event, handlerCx) => this.refilter(handlerCx));
    trackText(this.filter, { shown: () => this.visible });
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.setVisible(true, cx);
    this.focused = props.focused === true;
    if (this.focused) cx.spawn(async () => this.focusGrid());
  }

  update(props) {
    if (props.focused && !this.focused) this.focusGrid();
    this.focused = props.focused === true;
    followLifecycle(this, props, this.cx);
  }

  async close(cx) {
    this.setVisible(false, cx);
  }

  focusGrid() {
    this.handle.focus();
  }

  setVisible(visible, cx) {
    if (visible === this.visible) return;
    this.visible = visible;
    this.watchRun += 1;
    for (const watch of this.watches) watch.cancel();
    this.watches.clear();
    if (!visible || checking()) return;
    cx.spawn(async (task) => {
      this.task = task;
      await this.prepare();
      await this.reload(task);
      this.follow(task);
    });
  }

  async prepare() {
    await this.host.settled?.();
    if (this.pool !== null) return;
    this.config = normalizeGallery(this.host.config?.gallery);
    const { thumbConcurrency, maxBytes, cacheMaxDays, cacheMaxMegabytes } = this.config;
    this.pool = new ThumbPool({
      exec,
      dir: `${appHome()}/${BENCH_CACHE}/thumbs`,
      size: THUMB_SIZE,
      concurrency: thumbConcurrency,
      maxBytes,
      onChange: () => this.task?.notify(),
    });
    await this.pool.open(Date.now(), {
      maxAgeMs: cacheMaxDays * DAY_MS,
      maxBytes: cacheMaxMegabytes * MEGABYTE,
    });
  }

  async reload(task) {
    if (this.loading) {
      this.again = true;
      return;
    }
    this.loading = true;
    try {
      do {
        this.again = false;
        const found = await loadSources(exec, { home: home(), gallery: this.config });
        this.sources = found.sources;
        this.items = found.items;
        this.now = Date.now();
        this.loaded = true;
        this.rebuild(itemAt(this.boxes, this.focus)?.path ?? null);
        task.notify();
      } while (this.again);
    } finally {
      this.loading = false;
    }
  }

  follow(task) {
    const run = this.watchRun;
    for (const source of this.sources) this.watchDir(source.dir, run, task);
  }

  async nextChange(dir, task) {
    let watch = null;
    try {
      watch = watchFolder(dir);
      this.watches.add(watch);
      const paths = await watch;
      if (paths.length === 0) return "stop";
      if (touchesTop(paths, dir)) return "reload";
      return "skip";
    } catch {
      await task.sleep(WATCH_RETRY_MS);
      return "reload";
    } finally {
      this.watches.delete(watch);
    }
  }

  async watchDir(dir, run, task) {
    while (this.visible && run === this.watchRun) {
      const outcome = await this.nextChange(dir, task);
      if (outcome === "stop") return;
      if (outcome === "reload") {
        await task.sleep(WATCH_DEBOUNCE_MS);
        if (this.visible && run === this.watchRun) await this.reload(task);
      }
    }
  }

  rebuild(keepPath = null) {
    this.boxes = boxesFor(
      this.items,
      { source: this.source, query: this.query },
      this.now,
      this.config.boxSize
    );
    let next = this.focus;
    if (keepPath !== null) next = locate(this.boxes, keepPath) ?? next;
    this.focus = clampFocus(this.boxes, next);
    this.selection = prune(this.selection, this.tileRows());
    this.pool?.want(this.boxes[this.focus.box]?.items ?? []);
    storage()?.setItem(
      STORAGE_KEY,
      persisted({ source: this.source, query: this.query, box: this.focus.box })
    );
  }

  refilter(cx) {
    this.query = this.filter.value();
    this.focus = { box: 0, index: 0 };
    this.rebuild();
    cx.notify();
  }

  chooseSource(id, cx) {
    this.source = id;
    this.focus = { box: 0, index: 0 };
    this.rebuild();
    cx.notify();
  }

  moveTo(focus, cx) {
    const moved = focus.box !== this.focus.box;
    this.focus = focus;
    if (moved) this.rebuild();
    this.scroll.scroll_to_item(this.focus.index);
    cx.notify();
  }

  current() {
    return itemAt(this.boxes, this.focus);
  }

  tileRows() {
    const items = this.boxes[this.focus.box]?.items ?? [];
    return items.map((item) => ({ key: item.path, item }));
  }

  selectedItems() {
    return inOrder(this.selection, this.tileRows(), isTile).map((row) => row.item);
  }

  targets() {
    const picked = this.selectedItems();
    if (picked.length > 0) return picked;
    const item = this.current();
    if (item) return [item];
    return [];
  }

  targetRefs(items = this.targets()) {
    return refsOf(items.map((item) => this.refOf(item)));
  }

  flash(message, cx) {
    this.noticeId += 1;
    const id = this.noticeId;
    this.notice = message;
    cx.timer.after(NOTICE_MS, (task) => {
      if (this.noticeId !== id) return;
      this.notice = null;
      task.notify();
    });
    cx.notify();
  }

  open(item = this.current()) {
    if (!item) return;
    this.host.open({ kind: "image", path: item.path });
  }

  refOf(item) {
    if (!item) return null;
    let thumb = null;
    if (this.pool?.has(item)) thumb = thumbUrl(cacheKey(item));
    return fileRef({ path: item.path, thumb });
  }

  attach(cx) {
    const refs = this.targetRefs();
    if (refs.length > 0) this.host.refs.attach(refs, cx);
  }

  openMenu(event) {
    const items = this.targets();
    const refs = this.targetRefs(items);
    if (refs.length === 0) return;
    let extras = [];
    if (items.length === 1) {
      extras = [
        { id: "view", label: "Open in Workbench", run: () => this.open(items[0]) },
        { id: "copyimage", label: "Copy image", run: (menuCx) => this.copyImage(menuCx) },
      ];
    }
    this.host.refs.menu(refs, event, { extras, restore: () => this.focusGrid() });
  }

  copyPath(cx) {
    const items = this.targets();
    if (items.length === 0) return;
    cx.write_to_clipboard(items.map((item) => item.path).join("\n"));
    this.flash(actionLabels(items.length).copied, cx);
  }

  copyImage(cx) {
    const items = this.targets();
    if (items.length === 0) return;
    if (items.length > 1) {
      this.flash("Select one image to copy", cx);
      return;
    }
    const [item] = items;
    cx.spawn(async (task) => {
      const done = await media.copyImage(exec, item.path, `${appHome()}/${BENCH_TOOLS}/media`);
      if (done) this.flash("Image copied", task);
      if (!done) this.flash("Could not copy the image", task);
    });
  }

  reveal(cx) {
    const items = this.targets();
    const argv = revealArgv(items.slice(0, MAX_LAUNCH).map((item) => item.path));
    if (argv === null) return;
    cx.spawn(() => exec(argv[0], argv.slice(1)));
    if (items.length > MAX_LAUNCH)
      this.flash(`Used the first ${MAX_LAUNCH}, skipped ${items.length - MAX_LAUNCH} more.`, cx);
  }

  selectEverything(cx) {
    this.selection = selectAll(this.tileRows(), isTile, this.current()?.path ?? null);
    cx.notify();
  }

  clearSelection(cx) {
    this.selection = focusOnly(this.current()?.path ?? null);
    cx.notify();
  }

  extendBy(step, cx) {
    const item = this.current();
    const next = navigate(this.boxes, this.focus, step, this.columns);
    const target = itemAt(this.boxes, next);
    if (!item || !target || next.box !== this.focus.box) return;
    const from = withFocus(this.selection, item.path);
    this.selection = extendTo(from, this.tileRows(), target.path, isTile);
    this.moveTo(next, cx);
  }

  step(name, cx) {
    this.moveTo(navigate(this.boxes, this.focus, name, this.columns), cx);
    this.selection = focusOnly(this.current()?.path ?? null);
  }

  command(name, cx) {
    const actions = {
      open: () => this.open(),
      attach: () => this.attach(cx),
      "copy-image": () => this.copyImage(cx),
      "copy-path": () => this.copyPath(cx),
      "select-all": () => this.selectEverything(cx),
      clear: () => this.clearSelection(cx),
    };
    if (Object.hasOwn(actions, name)) return actions[name]();
    if (Object.hasOwn(EXTEND_STEPS, name)) return this.extendBy(EXTEND_STEPS[name], cx);
    this.step(name, cx);
  }

  press(event, cx) {
    if (isMenuKey(event)) {
      cx.stop_propagation();
      this.openMenu(undefined);
      return;
    }
    const name = commandFor(event);
    if (name === null) return;
    if (name === "clear" && this.selection.keys.size < 2) return;
    cx.stop_propagation();
    this.command(name, cx);
  }

  grab(cx) {
    this.grabbing = true;
    cx.timer.after(GRAB_RESET_MS, (task) => {
      this.grabbing = false;
      task.notify();
    });
  }

  select(index, event, cx) {
    cx.stop_propagation();
    this.focusGrid();
    this.moveTo({ box: this.focus.box, index }, cx);
    this.grab(cx);
    const item = this.current();
    if (!item) return;
    this.selection = pressSelect(
      this.selection,
      this.tileRows(),
      item.path,
      event.modifiers,
      isTile
    );
    this.pressed = { path: item.path, modifiers: event.modifiers };
    if (event.click_count >= 2) {
      this.open();
      return;
    }
    if (this.selection.keys.has(item.path))
      this.host.refs.press(this.targetRefs(this.selectedItems()), event);
  }

  release(index, cx) {
    this.grabbing = false;
    const pressed = this.pressed;
    this.pressed = null;
    const item = this.boxes[this.focus.box]?.items[index];
    if (!pressed || !item || pressed.path !== item.path || this.host.refs.dragged()) return;
    const next = releaseSelect(this.selection, item.path, pressed.modifiers);
    if (next === this.selection) return;
    this.selection = next;
    cx.notify();
  }

  selectSecondary(index, event, cx) {
    cx.stop_propagation();
    this.focusGrid();
    this.moveTo({ box: this.focus.box, index }, cx);
    const item = this.current();
    if (item) this.selection = secondarySelect(this.selection, item.path);
    this.openMenu(event);
  }

  button(tokens, fonts, spec) {
    return typed(div(), fonts.pixel, 12, tokens.t2)
      .id(`gallery-${spec.id}`)
      .h(24)
      .px(8)
      .flex_none()
      .flex()
      .items_center()
      .rounded(6)
      .border(1)
      .border_color(tokens.hairline)
      .hover((s) => s.bg(tokens.hover))
      .cursor_pointer()
      .on_mouse_down("left", (_event, cx) => {
        cx.stop_propagation();
        spec.run(cx);
      })
      .child(spec.label);
  }

  hand() {
    let sprite = HAND_IDLE;
    if (this.grabbing) sprite = HAND_GRAB;
    return image(spritePath("hand", sprite.file))
      .absolute()
      .top(-6)
      .right(-6)
      .w(sprite.width)
      .h(sprite.height)
      .flex_none();
  }

  art(tokens, fonts, item) {
    if (this.pool?.has(item))
      return image(thumbUrl(cacheKey(item)))
        .w(TILE_WIDTH - 2)
        .h(TILE_HEIGHT - 2)
        .flex_none()
        .rounded(7);
    const skipped = this.pool?.skipped(item) === true;
    let label = item.ext.toUpperCase();
    if (skipped) label = "NO PREVIEW";
    return typed(div(), fonts.mono, 11, tokens.t3)
      .size_full()
      .flex()
      .items_center()
      .justify_center()
      .child(label)
      .when(!skipped, (el) => pulsing(el, LOADING_PULSE, { reduced: this.look.reduceMotion() }));
  }

  tile(tokens, fonts, item, index) {
    const focused = index === this.focus.index;
    const selected = this.selection.keys.has(item.path);
    const frame = div()
      .id(`gallery-tile-${index}`)
      .relative()
      .w(TILE_WIDTH)
      .h(TILE_HEIGHT)
      .flex_none()
      .rounded(8)
      .border(1)
      .border_color(tokens.hairline)
      .bg(tokens.raise)
      .overflow_hidden()
      .cursor_pointer()
      .when(!focused, (el) => el.hover((s) => s.bg(tokens.hover)))
      .on_mouse_down("left", (event, cx) => this.select(index, event, cx))
      .on_mouse_down("right", (event, cx) => this.selectSecondary(index, event, cx))
      .on_mouse_up("left", (_event, cx) => this.release(index, cx))
      .child(this.art(tokens, fonts, item))
      .when(selected, (el) =>
        el.child(
          div()
            .absolute()
            .inset_0()
            .rounded(8)
            .bg(tokens.selected)
            .when(!focused, (ring) => ring.border(2).border_color(tokens.blue))
        )
      )
      .when(focused, (el) =>
        el.child(div().absolute().inset_0().rounded(8).border(2).border_color(tokens.blue))
      );
    return v_flex()
      .id(`gallery-cell-${index}`)
      .relative()
      .w(TILE_WIDTH)
      .flex_none()
      .gap(2)
      .child(frame)
      .when(focused, (el) => el.child(this.hand()))
      .child(
        typed(div(), fonts.body, 11.5, tokens.t3)
          .h(16)
          .w(TILE_WIDTH)
          .truncate()
          .when(focused, (el) => el.child(item.name))
      );
  }

  pager(tokens, fonts, label, name) {
    return this.button(tokens, fonts, { id: name, label, run: (cx) => this.command(name, cx) });
  }

  boxBand(tokens, fonts, box) {
    return h_flex()
      .h(28)
      .w_full()
      .flex_none()
      .px(12)
      .gap(8)
      .items_center()
      .border_b(1)
      .border_color(tokens.hairline)
      .child(
        typed(div(), fonts.pixel, 12, tokens.t1).truncate().child(`BOX ${box.number} · ${box.name}`)
      )
      .child(div().flex_1())
      .child(this.pager(tokens, fonts, "[", "box-prev"))
      .child(
        typed(div(), fonts.mono, 11.5, tokens.t2).child(`${box.number} / ${this.boxes.length}`)
      )
      .child(this.pager(tokens, fonts, "]", "box-next"));
  }

  actions() {
    const count = this.targets().length;
    const labels = actionLabels(count);
    const actions = [
      { id: "copy-path", label: labels.path, run: (cx) => this.copyPath(cx) },
      { id: "reveal", label: "Reveal", run: (cx) => this.reveal(cx) },
    ];
    if (count < 2)
      actions.unshift({ id: "copy-image", label: "Copy image", run: (cx) => this.copyImage(cx) });
    if (canAttach(shared("layout")))
      actions.unshift({ id: "attach", label: labels.attach, run: (cx) => this.attach(cx) });
    return actions;
  }

  infoStrip(tokens, fonts) {
    const item = this.current();
    const strip = h_flex()
      .id("gallery-info")
      .w_full()
      .flex_none()
      .flex_wrap()
      .px(12)
      .py(6)
      .gap(8)
      .items_center()
      .border_t(1)
      .border_color(tokens.hairline);
    if (!item) return strip;
    const info = infoOf(this.targets());
    return strip
      .child(typed(div(), fonts.mono, 11.5, tokens.t3).flex_none().child(info.meta))
      .child(
        typed(div(), fonts.mono, 11.5, tokens.t3).flex_1().min_w(60).truncate().child(info.name)
      )
      .when(this.notice !== null, (el) =>
        el.child(typed(div(), fonts.pixel, 12, tokens.blue).flex_none().child(this.notice))
      )
      .children(this.actions().map((spec) => this.button(tokens, fonts, spec)));
  }

  grid(tokens, fonts, box) {
    const width = this.columns * TILE_WIDTH + (this.columns - 1) * TILE_GAP;
    return div()
      .id("gallery-grid")
      .w(width + FRAME_INSET)
      .h_full()
      .min_h(0)
      .p(FRAME_PAD)
      .overflow_y_scroll()
      .track_scroll(this.scroll)
      .flex()
      .flex_row()
      .flex_wrap()
      .content_start()
      .gap(TILE_GAP)
      .children(box.items.map((item, index) => this.tile(tokens, fonts, item, index)));
  }

  boxFrame(tokens, fonts) {
    const box = this.boxes[this.focus.box];
    return v_flex()
      .id("gallery-box")
      .flex_1()
      .min_h(0)
      .mx(FRAME_PAD)
      .mb(FRAME_PAD)
      .rounded(12)
      .overflow_hidden()
      .bg(tokens.raise)
      .border(1)
      .border_color(tokens.hairline)
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.press(event, cx))
      .child(this.boxBand(tokens, fonts, box))
      .child(
        h_flex()
          .flex_1()
          .min_h(0)
          .w_full()
          .justify_center()
          .child(this.grid(tokens, fonts, box))
      )
      .child(this.infoStrip(tokens, fonts));
  }

  message(tokens, fonts, title, body) {
    return v_flex()
      .flex_1()
      .items_center()
      .justify_center()
      .gap(6)
      .px(24)
      .child(typed(div(), fonts.pixel, 12, tokens.t1).child(title))
      .child(typed(div(), fonts.body, 12.5, tokens.t3).child(body));
  }

  notices(tokens, fonts) {
    return v_flex()
      .id("gallery-notices")
      .mx(FRAME_PAD)
      .gap(4)
      .children(
        describeErrors(this.sources).map((line) =>
          typed(div(), fonts.body, 12, tokens.t2)
            .px(10)
            .py(6)
            .mb(4)
            .rounded(8)
            .bg(tokens.raise)
            .border(1)
            .border_color(tokens.amber)
            .child(line)
        )
      );
  }

  filterField(tokens) {
    return div()
      .id("gallery-filter")
      .flex_1()
      .min_w(120)
      .h(28)
      .px(8)
      .flex()
      .items_center()
      .rounded(6)
      .border(1)
      .border_color(tokens.hairline)
      .bg(tokens.input)
      .child(Input.new(this.filter).h_full().w_full().text_size(12).text_color(tokens.t1));
  }

  controls(tokens, fonts) {
    const counts = pocketCounts(this.items, this.query);
    const pockets = POCKETS.map((pocket) => ({
      id: pocket.id,
      label: pocket.label,
      count: counts[pocket.id],
      onPress: (id, cx) => this.chooseSource(id, cx),
    }));
    return h_flex()
      .id("gallery-controls")
      .w_full()
      .flex_none()
      .flex_wrap()
      .px(FRAME_PAD)
      .py(8)
      .gap(8)
      .items_center()
      .child(pocketChips(tokens, pockets, this.source, fonts))
      .child(this.filterField(tokens));
  }

  renderContent(tokens, fonts) {
    if (!this.loaded)
      return this.message(
        tokens,
        fonts,
        "OPENING THE PC",
        "Reading your screenshots and downloads."
      );
    if (this.boxes.length > 0) return this.boxFrame(tokens, fonts);
    if (this.query !== "")
      return this.message(
        tokens,
        fonts,
        "NO MATCH",
        `Nothing named "${this.query}" in this pocket.`
      );
    return this.message(
      tokens,
      fonts,
      "EMPTY BOX",
      "Screenshots and downloaded images show up here."
    );
  }

  render() {
    const tokens = this.look.tokens();
    const fonts = this.look.fonts();
    return v_flex()
      .id("gallery")
      .size_full()
      .on_size_change((size, cx) => {
        const columns = columnsFor(size.width - FRAME_INSET * 2);
        if (columns === this.columns) return;
        this.columns = columns;
        cx.notify();
      })
      .child(headerBand(tokens, "Gallery", [{ keys: "[ ]" }], [], fonts))
      .child(this.controls(tokens, fonts))
      .child(this.notices(tokens, fonts))
      .child(this.renderContent(tokens, fonts));
  }
}
