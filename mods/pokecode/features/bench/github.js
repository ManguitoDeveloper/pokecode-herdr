import { View, div, image, svg } from "gpui-kit";
import { Scrollbar, Textarea, TextareaState, TextView, h_flex, v_flex } from "gpui-base";
import { appHome, checking, readTextFile } from "herdr";
import { exec } from "../../shared/lib/io/commands.js";
import { glyphIn } from "../../shared/assets/assets.js";
import { onCreatures } from "../../shared/lib/sprites/sprites.js";
import { hpTrack, pixelNumber } from "../../shared/ui/hp-bar/hp-bar.js";
import { BAR_PX, pixelDigits } from "../../shared/ui/hp-bar/hp-bar.model.js";
import { pulsing } from "../../shared/ui/pulse.js";
import { dropText, trackText } from "../../shared/ui/text-focus.js";
import { prRef } from "./refs.js";
import { cursor, headerBand, pocketChips, pressed, typed } from "./chrome.js";
import { isMenuKey } from "./contextmenu.js";
import {
  CHECK_MARKS,
  CI_DOT_TONES,
  DRAFT_CHIP,
  LETTER_TONES,
  OWN_REVIEW_NOTE,
  PAGES,
  POCKETS,
  PullStore,
  ago,
  bodyText,
  chipsOf,
  cycle,
  entryAction,
  headOf,
  initialsOf,
  isOwnPull,
  listAction,
  openingPocket,
  pocketItems,
  prRequest,
  requestOf,
  reviewChip,
  reviewEventOf,
  reviewEventsFor,
  reviewProblem,
  rowsFor,
  safeUrl,
  scaleOf,
  selectionAfter,
  statBars,
  statusLine,
  truncatedFiles,
} from "./ghmodel.js";
import { createRowScroll, revealRow, rowList } from "./rowlist.js";
import { Wake } from "./wake.js";
import { LOADING_PULSE, Look } from "./theme.js";
import { followLifecycle, registerClose, windowActive } from "./lifecycle.js";

export const HINTS = [
  { keys: "⏎", label: "Open" },
  { keys: "A", label: "Attach" },
  { keys: "⌘C", label: "Copy URL" },
  { keys: "[ ]", label: "Pages" },
  { keys: "R", label: "Refresh" },
];

export const PANEL_HINTS = [
  { keys: "⏎", label: "Open on GitHub" },
  { keys: "⌘C", label: "Copy URL" },
  { keys: "[ ]", label: "Pages" },
  { keys: "esc", label: "Back" },
];

const BRACKET_HINTS = [{ keys: "[" }, { keys: "]" }];
const ROW_HEIGHT = 44;
const SPRITE_SIZE = 32;
const ENTRY_SPRITE = 48;
const TICK_MS = 3000;
const PLACEHOLDER_ROWS = [0.7, 0.55, 0.62, 0.4];
const NO_DESCRIPTION = "No description.";
const REFRESH_SUFFIX = { true: " · refreshing", false: "" };
const POCKET_STEPS = { pocketPrev: -1, pocketNext: 1 };
const PAGE_STEPS = { pagePrev: -1, pageNext: 1 };
const SEND_LABELS = { true: "Sending…", false: "Send" };
const IDLE_REVIEW = Object.freeze({ sending: false, error: null, sent: false });
const FIRST_EVENT = "COMMENT";

let sharedStore = null;

function storeOf(props) {
  if (props?.store) return props.store;
  sharedStore ??= new PullStore({ exec });
  return sharedStore;
}

function openUrl(cx, url) {
  const safe = safeUrl(url);
  if (safe !== null) cx.open_url(safe);
}

function chipView(t, f, chip) {
  return typed(div(), f.small, 9, t.onAccent)
    .h(20)
    .px(8)
    .flex_none()
    .flex()
    .items_center()
    .rounded(6)
    .bg(t[chip.tone])
    .child(chip.label);
}

function dotView(t, ci) {
  const tone = CI_DOT_TONES[ci];
  const dot = div().w(8).h(8).flex_none().rounded(4);
  if (tone === null || tone === undefined) return dot.border(1).border_color(t.t3);
  return dot.bg(t[tone]);
}

function spriteView(icon, size) {
  if (icon === null) return div().w(size).h(size).flex_none();
  return image(icon).w(size).h(size).flex_none();
}

function initialsChip(t, f, name) {
  return typed(div(), f.mono, 10, t.t1)
    .w(22)
    .h(22)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(11)
    .bg(t.raise2)
    .child(initialsOf(name));
}

function textButton(t, f, id, label, handler) {
  return typed(div(), f.pixel, 12, t.t2)
    .id(id)
    .h(26)
    .px(10)
    .flex_none()
    .flex()
    .items_center()
    .rounded(7)
    .border(1)
    .border_color(t.hairline)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_mouse_down("left", pressed(handler))
    .child(label);
}

function placeholderRows(t, reduceMotion) {
  return v_flex()
    .gap(10)
    .p(12)
    .children(
      PLACEHOLDER_ROWS.map((share, index) =>
        div()
          .id(`pokedex-placeholder-${index}`)
          .h(14)
          .rounded(4)
          .bg(t.raise2)
          .w(Math.round(share * 280))
          .when(!reduceMotion, (el) => pulsing(el, LOADING_PULSE))
      )
    );
}

function errorCard(t, f, card, retry) {
  return v_flex()
    .id("pokedex-error")
    .size_full()
    .items_center()
    .justify_center()
    .gap(10)
    .px(24)
    .child(typed(div(), f.pixel, 12, t.t1).child(card.title))
    .when(card.detail !== "", (el) =>
      el.child(typed(div(), f.mono, 11.5, t.t3).max_w_full().truncate().child(card.detail))
    )
    .child(typed(div(), f.body, 12.5, t.t3).child("Run this in a terminal, then retry:"))
    .child(
      typed(div(), f.mono, 12, t.t1)
        .id("pokedex-error-command")
        .px(10)
        .py(6)
        .rounded(8)
        .bg(t.well)
        .cursor_pointer()
        .on_mouse_down(
          "left",
          pressed((_event, cx) => cx.write_to_clipboard(card.command))
        )
        .child(card.command)
    )
    .child(textButton(t, f, "pokedex-error-retry", "Retry", retry));
}

function emptyText(t, f, text) {
  return div()
    .size_full()
    .flex()
    .items_center()
    .justify_center()
    .px(24)
    .py(24)
    .child(typed(div(), f.body, 13, t.t3).child(text));
}

class Pokedex extends View {
  setup(props, cx) {
    this.options = props ?? {};
    registerClose(props?.host, props?.key, this, cx);
    const given = props?.look ?? props?.host?.look ?? null;
    this.ownsLook = given === null;
    this.look = given ?? new Look();
    this.store = storeOf(props);
    this.task = cx;
    if (checking()) return;
    this.wake = new Wake();
    this.wake.start(cx);
    this.unhear = onCreatures(() => this.wake.notify());
    if (this.ownsLook) this.look.onLook(cx);
    cx.spawn(async (task) => {
      await this.store.loadAssets(readTextFile, appHome());
      task.notify();
    });
  }

  update(props) {
    const was = this.options.focused === true;
    this.options = props ?? this.options;
    if (!was && this.options.focused === true) this.grabFocus();
    followLifecycle(this, props, this.task);
  }

  grabFocus() {
    this.task.spawn(() => this.focus.focus());
  }

  openTab(request) {
    this.options.host?.open?.(request);
  }

  closeTab() {
    const { host, key } = this.options;
    if (key !== undefined) host?.close?.(key);
  }

  stop() {
    this.stopped = true;
    this.ticker?.cancel();
    this.unhear?.();
    this.wake?.stop();
    if (this.ownsLook) this.look.stop();
  }

  async close(_cx) {
    this.stop();
  }
}

class PokedexList extends Pokedex {
  init(props, cx) {
    this.setup(props, cx);
    this.shown = true;
    this.focus = cx.focus_handle();
    this.scroll = createRowScroll();
    this.pocket = POCKETS[0].id;
    this.pocketOpened = false;
    this.selectedId = null;
    this.wasActive = windowActive();
    if (checking()) return;
    if (this.options.focused === true) this.grabFocus();
    this.schedule(cx);
    cx.spawn((task) => this.reload(task));
  }

  async reload(cx) {
    await this.store.refresh();
    this.settleSelection();
    cx.notify();
  }

  setVisible(visible, cx) {
    if (visible === this.shown) return;
    this.shown = visible;
    this.ticker?.cancel();
    if (!visible || this.stopped) return;
    this.schedule(cx);
    cx.spawn((task) => this.reload(task));
  }

  schedule(cx) {
    this.ticker = cx.timer.after(TICK_MS, (task) => {
      this.tick(task);
      if (!this.stopped) this.schedule(task);
    });
  }

  tick(cx) {
    const active = windowActive();
    const regained = active && !this.wasActive;
    this.wasActive = active;
    const visible = active || this.options.focused === true;
    if (this.store.due(visible) || (regained && this.store.dueOnFocus(visible))) {
      cx.spawn((task) => this.reload(task));
    }
  }

  settleSelection() {
    const snapshot = this.store.snapshot();
    if (!this.pocketOpened && snapshot.loaded) {
      this.pocketOpened = true;
      this.pocket = openingPocket(snapshot.rows, this.pocket);
    }
    const rows = rowsFor(snapshot.rows, this.pocket);
    if (rows.some((row) => row.id === this.selectedId)) return;
    this.selectedId = rows[0]?.id ?? null;
  }

  setPocket(id, cx) {
    this.pocketOpened = true;
    this.pocket = id;
    this.selectedId = null;
    this.settleSelection();
    cx.notify();
  }

  choose(id, preview, cx) {
    const row = rowsFor(this.store.snapshot().rows, this.pocket).find((entry) => entry.id === id);
    if (!row) return;
    this.selectedId = id;
    this.openTab(prRequest(row, preview));
    cx.notify();
  }

  move(action, cx) {
    const rows = rowsFor(this.store.snapshot().rows, this.pocket);
    const next = selectionAfter(rows, this.selectedId, action);
    if (next === null) return;
    this.selectedId = next;
    revealRow(
      this.scroll,
      rows.findIndex((row) => row.id === next),
      rows.length
    );
    cx.notify();
  }

  selectedRow() {
    return rowsFor(this.store.snapshot().rows, this.pocket).find(
      (entry) => entry.id === this.selectedId
    );
  }

  refOf(row) {
    return prRef({
      url: row?.url,
      title: row?.title ?? "",
      number: row?.number ?? null,
      repo: row?.repo ?? "",
    });
  }

  attachSelected(cx) {
    const ref = this.refOf(this.selectedRow());
    if (ref !== null) this.options.host?.refs?.attach([ref], cx);
  }

  openMenu(event) {
    const row = this.selectedRow();
    const ref = this.refOf(row);
    if (ref === null) return;
    const extras = [
      { id: "pr", label: "Open pull request", run: (menuCx) => this.choose(row.id, false, menuCx) },
    ];
    this.options.host?.refs?.menu([ref], event, { extras, restore: () => this.focus.focus() });
  }

  onRowPress(row, event, cx) {
    cx.stop_propagation();
    this.focus.focus();
    this.selectedId = row.id;
    const ref = this.refOf(row);
    if (ref !== null) this.options.host?.refs?.press([ref], event);
    cx.notify();
  }

  onRowClick(row, cx) {
    if (this.options.host?.refs?.dragged() === true) return;
    this.choose(row.id, true, cx);
  }

  onRowSecondary(row, event, cx) {
    cx.stop_propagation();
    this.focus.focus();
    this.selectedId = row.id;
    this.openMenu(event);
    cx.notify();
  }

  copySelected(cx) {
    const row = rowsFor(this.store.snapshot().rows, this.pocket).find(
      (entry) => entry.id === this.selectedId
    );
    const url = safeUrl(row?.url);
    if (url !== null) cx.write_to_clipboard(url);
  }

  stepPocket(delta, cx) {
    const index = POCKETS.findIndex((pocket) => pocket.id === this.pocket);
    this.setPocket(POCKETS[cycle(index, delta, POCKETS.length)].id, cx);
  }

  act(action, cx) {
    if (action === "open") return this.choose(this.selectedId, false, cx);
    if (action === "copy") return this.copySelected(cx);
    if (action === "attach") return this.attachSelected(cx);
    if (action === "refresh") return cx.spawn((task) => this.reload(task));
    if (Object.hasOwn(POCKET_STEPS, action)) return this.stepPocket(POCKET_STEPS[action], cx);
    return this.move(action, cx);
  }

  onKey(event, cx) {
    if (isMenuKey(event)) {
      cx.stop_propagation();
      this.openMenu(undefined);
      return;
    }
    const action = listAction(event);
    if (action !== null) this.act(action, cx);
  }

  rowView(t, f, row, animated) {
    const selected = row.id === this.selectedId;
    const dir = this.store.settings.pokecodeDir;
    return h_flex()
      .id(`pokedex-row-${row.id}`)
      .h(ROW_HEIGHT)
      .w_full()
      .items_center()
      .gap(8)
      .px(10)
      .rounded(8)
      .border(1)
      .border_color(t.glassChat)
      .when(selected, (el) => el.bg(t.selected).border_color(t.selectedRing))
      .child(
        div()
          .w(11)
          .flex_none()
          .when(selected, (el) => el.child(cursor(t, dir, animated)))
      )
      .child(spriteView(this.store.iconOf(row.repo), SPRITE_SIZE))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(typed(div(), f.mono, 11.5, t.t3).child(row.dexNo))
          .child(
            typed(div(), f.body, 13, t.t1)
              .font_weight(500)
              .whitespace_nowrap()
              .truncate()
              .child(row.title)
          )
      )
      .when(row.draft, (el) => el.child(chipView(t, f, DRAFT_CHIP)))
      .child(dotView(t, row.ci));
  }

  listView(t, f, rows) {
    const animated = !this.look.reduceMotion();
    const on = {
      press: (row, event, cx) => this.onRowPress(row, event, cx),
      click: (row, _event, cx) => this.onRowClick(row, cx),
      secondary: (row, event, cx) => this.onRowSecondary(row, event, cx),
    };
    return v_flex()
      .relative()
      .flex_1()
      .min_h(0)
      .px(6)
      .child(
        rowList({
          id: "pokedex-rows",
          rows,
          rowSize: ROW_HEIGHT,
          keyOf: (row) => row.id,
          build: (row) => this.rowView(t, f, row, animated),
          scroll: this.scroll,
          on,
        })
      )
      .child(Scrollbar.vertical("pokedex-rows").absolute().inset_0());
  }

  bodyView(t, f, snapshot, rows) {
    const retry = (_event, cx) => cx.spawn((task) => this.reload(task));
    if (!snapshot.loaded && snapshot.error !== null) return errorCard(t, f, snapshot.error, retry);
    if (!snapshot.loaded) return placeholderRows(t, this.look.reduceMotion());
    if (rows.length === 0) return emptyText(t, f, "No pull requests in this pocket");
    return this.listView(t, f, rows);
  }

  render(_cx) {
    const t = this.look.tokens();
    const f = this.look.fonts();
    const snapshot = this.store.snapshot();
    const rows = rowsFor(snapshot.rows, this.pocket);
    const pockets = pocketItems(snapshot.rows).map((item) => ({
      ...item,
      onPress: (id, cx) => this.setPocket(id, cx),
    }));
    const refresh = textButton(t, f, "pokedex-refresh", "Refresh", (_event, cx) =>
      cx.spawn((task) => this.reload(task))
    );
    return v_flex()
      .id("pokedex")
      .size_full()
      .track_focus(this.focus)
      .on_key_down((event, cx) => this.onKey(event, cx))
      .on_mouse_down("left", () => this.focus.focus())
      .child(headerBand(t, "Pokédex · Pull requests", BRACKET_HINTS, [refresh], f))
      .child(
        h_flex()
          .px(12)
          .py(8)
          .child(pocketChips(t, pockets, this.pocket, f))
      )
      .when(snapshot.loaded && snapshot.error !== null, (el) =>
        el.child(
          typed(div(), f.body, 12, t.amber)
            .id("pokedex-banner")
            .px(12)
            .py(4)
            .truncate()
            .child(`${snapshot.error.title}. Run: ${snapshot.error.command}`)
        )
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .child(this.bodyView(t, f, snapshot, rows))
      )
      .child(
        typed(div(), f.small, 9, t.t3)
          .id("pokedex-status")
          .h(24)
          .px(12)
          .flex_none()
          .flex()
          .items_center()
          .child(`${statusLine(snapshot, Date.now())}${REFRESH_SUFFIX[snapshot.loading]}`)
      );
  }
}

function factRow(t, f, label, value) {
  return h_flex()
    .gap(8)
    .items_center()
    .child(typed(div(), f.pixel, 12, t.t3).w(80).flex_none().child(label))
    .child(value);
}

function bodyWell(t, f, text) {
  if (text === "") return typed(div(), f.body, 13, t.t3).child(NO_DESCRIPTION);
  return div()
    .w_full()
    .p(12)
    .rounded(10)
    .bg(t.well)
    .text_color(t.t1)
    .child(TextView.markdown("pr-body", text).on_link_click((url, cx) => openUrl(cx, url)));
}

function infoPage(ctx) {
  const { t, f, info, now } = ctx;
  const mono = (text) => typed(div(), f.mono, 12, t.t1).truncate().child(text);
  const body = (text) => typed(div(), f.body, 13, t.t1).child(text);
  const reviewers = h_flex()
    .gap(6)
    .items_center()
    .flex_wrap()
    .children(info.requested.map((name) => initialsChip(t, f, name)));
  return v_flex()
    .gap(8)
    .child(factRow(t, f, "Author", body(`@${info.author}`)))
    .child(factRow(t, f, "Branch", mono(`${info.base} ← ${info.head}`)))
    .child(factRow(t, f, "Created", mono(`${ago(info.createdAt, now)} ago`)))
    .child(factRow(t, f, "Updated", mono(`${ago(info.updatedAt, now)} ago`)))
    .when(info.requested.length > 0, (el) => el.child(factRow(t, f, "Reviewers", reviewers)))
    .child(div().h(4))
    .child(bodyWell(t, f, bodyText(info.body)));
}

function fileRow(t, f, file, index) {
  return h_flex()
    .id(`pr-file-${index}`)
    .h(26)
    .items_center()
    .gap(8)
    .child(
      typed(div(), f.mono, 11.5, t[LETTER_TONES[file.letter] ?? "amber"])
        .w(14)
        .flex_none()
        .child(file.letter)
    )
    .child(
      typed(div(), f.mono, 12, t.t1)
        .flex_1()
        .min_w(0)
        .whitespace_nowrap()
        .overflow_hidden()
        .text_ellipsis_start()
        .child(file.path)
    )
    .child(typed(div(), f.mono, 11.5, t.mint).flex_none().child(`+${file.additions}`))
    .child(typed(div(), f.mono, 11.5, t.red).flex_none().child(`−${file.deletions}`));
}

function filesPage(ctx) {
  const { t, f, info, detail } = ctx;
  const note = truncatedFiles(info, detail.files);
  if (detail.files.length === 0) return emptyText(t, f, "No files in this pull request");
  return v_flex()
    .child(typed(div(), f.pixel, 12, t.t3).h(24).child(`${detail.files.length} files`))
    .children(detail.files.map((file, index) => fileRow(t, f, file, index)))
    .when(note !== null, (el) => el.child(typed(div(), f.body, 12, t.t3).py(6).child(note)));
}

function checkMark(t, dir, state) {
  const mark = CHECK_MARKS[state];
  if (mark.glyph === null)
    return div().w(10).h(10).flex_none().rounded(5).border(1).border_color(t[mark.tone]);
  return svg(glyphIn(dir, mark.glyph)).w(10).h(10).flex_none().text_color(t[mark.tone]);
}

function checkRow(ctx, check, index) {
  const { t, f, dir } = ctx;
  const link = safeUrl(check.url);
  return h_flex()
    .id(`pr-check-${index}`)
    .h(30)
    .items_center()
    .gap(10)
    .when(link !== null, (el) =>
      el.cursor_pointer().on_mouse_down(
        "left",
        pressed((_event, cx) => openUrl(cx, link))
      )
    )
    .child(checkMark(t, dir, check.state))
    .child(typed(div(), f.body, 13, t.t1).flex_1().min_w(0).truncate().child(check.name))
    .when(check.conclusion !== null, (el) =>
      el.child(
        typed(div(), f.mono, 11, t.t3).flex_none().child(String(check.conclusion).toLowerCase())
      )
    )
    .when(link !== null, (el) =>
      el.child(typed(div(), f.small, 9, t.blue).flex_none().child("Open"))
    );
}

function checksPage(ctx) {
  const { t, f, detail } = ctx;
  if (detail.checks.length === 0) return emptyText(t, f, "No checks reported");
  return v_flex().children(detail.checks.map((check, index) => checkRow(ctx, check, index)));
}

function reviewRow(ctx, review, index) {
  const { t, f, now } = ctx;
  return h_flex()
    .id(`pr-review-${index}`)
    .h(34)
    .items_center()
    .gap(10)
    .child(initialsChip(t, f, review.author))
    .child(typed(div(), f.body, 13, t.t1).flex_1().min_w(0).truncate().child(review.author))
    .child(chipView(t, f, reviewChip(review.state)))
    .child(
      typed(div(), f.mono, 11, t.t3)
        .w(34)
        .flex_none()
        .text_right()
        .child(ago(review.submittedAt, now))
    );
}

function reviewList(ctx) {
  const { t, f, detail } = ctx;
  if (detail.reviews.length === 0)
    return typed(div(), f.body, 13, t.t3).py(8).child("No reviews yet");
  return v_flex().children(detail.reviews.map((review, index) => reviewRow(ctx, review, index)));
}

function reviewsPage(ctx) {
  return v_flex().gap(8).child(ctx.composer()).child(reviewList(ctx));
}

const PAGE_VIEWS = { info: infoPage, files: filesPage, checks: checksPage, reviews: reviewsPage };

const VALUE_WIDTH = pixelDigits("0".repeat(5)).width;

function barRow(t, f, bar) {
  return h_flex()
    .id(`pr-bar-${bar.id}`)
    .items_center()
    .gap(8)
    .child(typed(div(), f.pixel, 12, t.t3).w(64).flex_none().child(bar.label))
    .child(
      div()
        .flex_1()
        .min_w(BAR_PX.trackMin)
        .child(hpTrack({ ratio: bar.ratio, tone: bar.strip }))
    )
    .child(
      h_flex()
        .w(VALUE_WIDTH)
        .flex_none()
        .justify_end()
        .child(pixelNumber(String(bar.value)))
    );
}

class PokedexEntry extends Pokedex {
  init(props, cx) {
    this.setup(props, cx);
    this.request = requestOf(props);
    this.focus = cx.focus_handle();
    this.page = PAGES[0].id;
    this.value = this.store.peekDetail(this.request.rev);
    this.typing = false;
    this.reviewEvent = FIRST_EVENT;
    this.review = IDLE_REVIEW;
    this.body = TextareaState.new({ placeholder: "Write a comment", rows: 3 });
    trackText(this.body, {
      changed: (on, task) => this.setTyping(on, task),
      shown: () => this.shown !== false && this.page === "reviews",
    });
    if (checking()) return;
    if (this.options.focused === true) this.grabFocus();
    cx.spawn((task) => this.load(task, false));
    if (this.store.snapshot().account === null) {
      cx.spawn(async (task) => {
        await this.store.ensureAccount();
        task.notify();
      });
    }
    if (!this.store.snapshot().loaded) {
      cx.spawn(async (task) => {
        await this.store.refresh();
        task.notify();
      });
    }
  }

  update(props) {
    super.update(props);
    const request = requestOf(props);
    if (request.rev === this.request.rev) return;
    this.request = request;
    this.value = this.store.peekDetail(request.rev);
    this.reviewEvent = FIRST_EVENT;
    this.review = IDLE_REVIEW;
    this.body.set_value("");
  }

  setVisible(visible) {
    this.shown = visible;
  }

  async close(cx) {
    await super.close(cx);
    dropText(this.body);
    this.body.release();
  }

  setTyping(on, cx) {
    this.typing = on;
    cx.notify();
  }

  setReviewEvent(id, cx) {
    this.reviewEvent = id;
    this.review = IDLE_REVIEW;
    cx.notify();
  }

  chosenEvent() {
    return reviewEventOf(this.info(), this.store.snapshot().account, this.reviewEvent);
  }

  sendReview(cx) {
    if (this.review.sending) return;
    const event = this.chosenEvent();
    const body = this.body.value().trim();
    const problem = reviewProblem(event.id, body);
    if (problem !== null) {
      this.review = { sending: false, error: problem, sent: false };
      cx.notify();
      return;
    }
    this.review = { sending: true, error: null, sent: false };
    cx.notify();
    cx.spawn((task) => this.deliver(task, event.id, body));
  }

  async deliver(cx, event, body) {
    const rev = this.request.rev;
    const result = await this.store.submitReview(rev, event, body);
    if (this.stopped || rev !== this.request.rev) return;
    if (!result.ok) {
      this.review = { sending: false, error: result.message, sent: false };
      cx.notify();
      return;
    }
    this.body.set_value("");
    this.review = { sending: false, error: null, sent: true };
    cx.notify();
    await this.load(cx, true);
  }

  async load(cx, force) {
    const rev = this.request.rev;
    const value = await this.store.detail(rev, force);
    if (rev !== this.request.rev) return;
    this.value = value;
    cx.notify();
  }

  info() {
    return headOf(this.request, this.store.snapshot().rows, this.value);
  }

  copyUrl(cx) {
    const url = safeUrl(this.info().url);
    if (url !== null) cx.write_to_clipboard(url);
  }

  setPage(id, cx) {
    this.page = id;
    cx.notify();
  }

  stepPage(delta, cx) {
    const index = PAGES.findIndex((page) => page.id === this.page);
    this.setPage(PAGES[cycle(index, delta, PAGES.length)].id, cx);
  }

  act(action, cx) {
    if (action === "open") return openUrl(cx, this.info().url);
    if (action === "copy") return this.copyUrl(cx);
    if (action === "back") return this.closeTab();
    if (action === "refresh") return cx.spawn((task) => this.load(task, true));
    return this.stepPage(PAGE_STEPS[action], cx);
  }

  typingKey(event, cx) {
    if (event.key !== "escape") return;
    this.focus.focus();
    cx.stop_propagation();
    cx.notify();
  }

  onKey(event, cx) {
    if (this.typing) {
      this.typingKey(event, cx);
      return;
    }
    const action = entryAction(event);
    if (action !== null) this.act(action, cx);
  }

  eventChip(t, f, event, active) {
    return typed(div(), f.pixel, 12, t.t1)
      .id(`pr-review-event-${event.id}`)
      .h(26)
      .px(10)
      .flex_none()
      .flex()
      .items_center()
      .rounded(7)
      .border(1)
      .border_color(t.hairline)
      .when(active, (el) => el.bg(t.selected).border_color(t.selectedRing))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_mouse_down(
        "left",
        pressed((_event, cx) => this.setReviewEvent(event.id, cx))
      )
      .child(event.label);
  }

  bodyField(t) {
    return div()
      .id("pr-review-field")
      .w_full()
      .p(8)
      .rounded(8)
      .border(1)
      .border_color(t.hairline)
      .when(this.typing, (el) => el.border_color(t.selectedRing))
      .bg(t.input)
      .cursor_text()
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .child(Textarea.new(this.body).w_full().text_size(12.5).text_color(t.t1));
  }

  composerView(t, f, info) {
    const account = this.store.snapshot().account;
    const active = reviewEventOf(info, account, this.reviewEvent).id;
    const { sending, error, sent } = this.review;
    const send = textButton(t, f, "pr-review-send", SEND_LABELS[sending], (_event, cx) =>
      this.sendReview(cx)
    );
    return v_flex()
      .id("pr-review-box")
      .gap(8)
      .pb(10)
      .child(typed(div(), f.pixel, 12, t.t3).child("Leave a review"))
      .child(
        h_flex()
          .gap(6)
          .flex_wrap()
          .children(
            reviewEventsFor(info, account).map((event) =>
              this.eventChip(t, f, event, event.id === active)
            )
          )
      )
      .when(isOwnPull(info, account), (el) =>
        el.child(typed(div(), f.body, 12, t.t3).id("pr-review-own-note").child(OWN_REVIEW_NOTE))
      )
      .child(this.bodyField(t))
      .when(error !== null, (el) =>
        el.child(typed(div(), f.body, 12, t.red).id("pr-review-error").child(error))
      )
      .when(sent, (el) =>
        el.child(typed(div(), f.body, 12, t.mint).id("pr-review-sent").child("Review sent."))
      )
      .child(h_flex().child(send));
  }

  topView(t, f, info) {
    return h_flex()
      .gap(12)
      .p(12)
      .items_start()
      .child(
        div()
          .w(72)
          .h(72)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(12)
          .bg(t.raise)
          .border(1)
          .border_color(t.hairline)
          .child(spriteView(this.store.iconOf(info.repo), ENTRY_SPRITE))
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(6)
          .child(typed(div(), f.mono, 12, t.t3).child(info.dexNo))
          .child(typed(div(), f.body, 16, t.t1).font_weight(600).child(info.title))
          .child(
            h_flex()
              .gap(6)
              .flex_wrap()
              .children(chipsOf(info).map((chip) => chipView(t, f, chip)))
          )
      );
  }

  pageView(ctx) {
    const { t, f } = ctx;
    if (this.value === null) return placeholderRows(t, this.look.reduceMotion());
    if (!this.value.ok)
      return errorCard(t, f, this.value.card, (_event, cx) =>
        cx.spawn((task) => this.load(task, true))
      );
    return PAGE_VIEWS[this.page]({
      ...ctx,
      info: this.value.detail.info,
      detail: this.value.detail,
    });
  }

  pocketsFor(detail) {
    const counts = {};
    if (detail)
      Object.assign(counts, {
        files: detail.files.length,
        checks: detail.checks.length,
        reviews: detail.reviews.length,
      });
    return PAGES.map((page) => ({
      ...page,
      count: counts[page.id],
      onPress: (id, cx) => this.setPage(id, cx),
    }));
  }

  render(_cx) {
    const t = this.look.tokens();
    const f = this.look.fonts();
    const info = this.info();
    const detail = this.value?.ok ? this.value.detail : null;
    const scale = scaleOf(this.store.snapshot().rows, info);
    const ctx = {
      t,
      f,
      info,
      now: Date.now(),
      dir: this.store.settings.pokecodeDir,
      composer: () => this.composerView(t, f, info),
    };
    return v_flex()
      .id("pokedex-entry")
      .size_full()
      .track_focus(this.focus)
      .on_key_down((event, cx) => this.onKey(event, cx))
      .on_mouse_down("left", () => this.focus.focus())
      .child(headerBand(t, `${info.dexNo} · ${info.repo}`, BRACKET_HINTS, [], f))
      .child(this.topView(t, f, info))
      .child(
        v_flex()
          .gap(6)
          .px(12)
          .pb(8)
          .children(statBars(info, scale).map((bar) => barRow(t, f, bar)))
      )
      .child(
        h_flex()
          .px(12)
          .py(6)
          .child(pocketChips(t, this.pocketsFor(detail), this.page, f))
      )
      .child(
        div()
          .flex_1()
          .min_h(0)
          .relative()
          .child(
            v_flex()
              .id(`pr-page-${this.page}`)
              .size_full()
              .overflow_y_scrollbar()
              .px(12)
              .py(8)
              .child(this.pageView(ctx))
          )
      );
  }
}

export { PokedexEntry, PokedexList };
