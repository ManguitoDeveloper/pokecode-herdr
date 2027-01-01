import { div, image, uniform_list } from "gpui-kit";
import {
  v_flex,
  h_flex,
  InputState,
  Input,
  Switch,
  Scrollbar,
  VirtualListScrollHandle,
  v_virtual_list,
} from "gpui-base";
import { spritePath } from "../../../shared/assets/assets.js";
import { paintOf } from "../../../shared/ui/bands.js";
import { blurLayers, ownsWheel, shield } from "../../../shared/ui/glass.js";
import { THUMB, choiceName, sectionItems } from "../utils/map-menu.js";
import { RANDOM } from "../utils/map-choice.js";
import { PLACEHOLDER_NAME, dexOf, normalizeName } from "../../../shared/lib/roster/species.js";
import { DEFAULT_ID } from "../../../shared/lib/harness/harness.js";
import { isGame, stylePanel } from "../../../shared/ui/style-kit.js";
import {
  ALL,
  ALL_GAMES,
  DEFAULT_FILTERS,
  TRAINER_CATEGORIES,
  TRAINER_SECTIONS,
  WALKS_LABEL,
  applyFilter,
  filterRows,
  gameOptions,
} from "../utils/trainer-menu.js";
import { dropText, trackText } from "../../../shared/ui/text-focus.js";
import { drawRow, teamSwitch } from "./team-rows.js";

const BOX = { width: 48, height: 36 };
const FRAME_RADIUS = 4;
const RANDOM_ICON = 24;
const BOX_ICON = { width: 68, height: 56 };
const SPECIES_ROW = 36;
const GAME_ROW = 36;
const KIND_ROW = 44;
const PANEL = {
  width: 380,
  minWidth: 280,
  height: 520,
  minHeight: 240,
  topMargin: 48,
  sideMargin: 16,
};
const PAD = 10;
const PANEL_RADIUS = 10;
const GAP = 8;
const FOCUS_DELAY_MS = 50;
const MAP_ROW = 64;
const PINNED_ROW = 48;
const SECTION_ROW = 28;
const THUMB_MARGIN = 8;
const NO_MENU = { rows: [], games: [], shown: null, choice: RANDOM, fallback: RANDOM };
const BACK_VIEWS = new Set(["species", "games"]);
/** @type {(...args: any[]) => any} */
const noop = () => {};
const CHOICE_VIEWS = {
  map: {
    list: "picker-maps",
    hover: "maps",
    hoverDefault: "map-default",
    button: "picker-map-default",
    pinned: "picker-map-random",
    randomNote: "A different map each time",
  },
  camp: {
    list: "picker-camps",
    hover: "camps",
    hoverDefault: "camp-default",
    button: "picker-camp-default",
    pinned: "picker-camp-random",
    randomNote: "A different camp each time",
  },
  trainer: {
    list: "picker-trainers",
    hover: "trainers",
    hoverDefault: "trainer-default",
    button: "picker-trainer-default",
    pinned: "picker-trainer-random",
    randomNote: "Picked for you",
    order: TRAINER_SECTIONS,
    filtered: true,
    empty: "No trainers match these filters",
  },
};

function revealIndex(items, menu) {
  const at = (key) => items.findIndex((item) => item.kind === "row" && item.key === key);
  const chosen = at(menu.choice);
  if (chosen !== -1) return chosen;
  return Math.max(0, at(menu.shown));
}

function placed(file, width, height) {
  return {
    file,
    width,
    height,
    left: Math.round((BOX.width - width) / 2),
    top: Math.round((BOX.height - height) / 2),
  };
}

function stillOf(id, entry) {
  const [width, height] = entry.size ?? [BOX.width, BOX.height];
  const scale = Math.min(1, BOX.width / width, BOX.height / height);
  return placed(
    spritePath(id, "still-0.png"),
    Math.round(width * scale),
    Math.round(height * scale)
  );
}

export function thumbOf(manifest, id) {
  const entry = id === null ? null : manifest?.species?.[id];
  if (!entry) return null;
  const lacking = manifest.missing?.icons ?? [];
  if (lacking.includes(id)) return stillOf(id, entry);
  return placed(spritePath(id, "icon.png"), BOX_ICON.width, BOX_ICON.height);
}

function speciesLabel(entry) {
  if (entry.form) return `${entry.name} (${entry.form})`;
  if (entry.shiny) return `${entry.name} (shiny)`;
  return entry.name;
}

function rankOf(row, needle) {
  if (/^\d+$/.test(needle) && Number(row.dex) === Number(needle)) return 0;
  if (row.name.toLowerCase().startsWith(needle)) return 1;
  return 2;
}

export function filterSpecies(manifest, query, hidden = new Set()) {
  const species = manifest?.species ?? {};
  const needle = String(query ?? "")
    .trim()
    .toLowerCase()
    .replace(/^#/, "");
  const key = normalizeName(needle);
  const rows = (manifest?.pool ?? [])
    .filter((id) => species[id] && !hidden.has(dexOf(id)))
    .map((id) => ({
      id,
      key: species[id].key ?? "",
      name: speciesLabel(species[id]),
      dex: dexOf(id),
    }));
  if (needle === "") return rows;
  return rows
    .filter(
      (row) =>
        row.name.toLowerCase().includes(needle) ||
        row.id.includes(needle) ||
        (key !== "" && row.key.includes(key))
    )
    .sort((a, b) => rankOf(a, needle) - rankOf(b, needle));
}

export function kindRows(kinds, manifest) {
  return Object.entries(kinds).map(([kind, item]) => ({
    key: kind,
    label: item.label,
    name: manifest?.species?.[item.id]?.name ?? PLACEHOLDER_NAME,
    thumb: thumbOf(manifest, item.id),
  }));
}

function panelShell(el, t, paint, size) {
  if (!isGame(paint?.style))
    return el
      .p(PAD)
      .bg(t.popover)
      .border(1)
      .border_color(t.border)
      .rounded(PANEL_RADIUS)
      .overflow_hidden();
  return stylePanel(el, paint, { token: "glassChat", radius: PANEL_RADIUS, pad: PAD, ...size });
}

export function panelSize(zone) {
  if (!zone) return { width: PANEL.width, height: PANEL.height };
  return {
    width: Math.max(PANEL.minWidth, Math.min(PANEL.width, zone.width - PANEL.sideMargin)),
    height: Math.max(PANEL.minHeight, Math.min(PANEL.height, zone.height - PANEL.topMargin)),
  };
}

function cropped(t, size, art) {
  const frame = div()
    .relative()
    .flex_none()
    .w(size.width)
    .h(size.height)
    .overflow_hidden()
    .rounded(FRAME_RADIUS)
    .bg(t.raised);
  if (!art) return frame;
  const place = { left: art.left, top: art.top, width: art.width, height: art.height };
  return frame.children(
    blurLayers({ file: art.file, place, height: size.height, radius: FRAME_RADIUS })
  );
}

function box(t, data) {
  return cropped(t, BOX, data);
}

function button(t, id, label, onClick, onHover, enabled = true, active = false) {
  const el = div()
    .id(id)
    .flex_none()
    .px(10)
    .py(4)
    .rounded(6)
    .border(1)
    .border_color(active ? t.accent : t.border)
    .text_size(11)
    .text_color(active ? t.accent : t.foreground)
    .when(active, (item) => item.bg(t.selected))
    .child(label);
  if (!enabled) return el.opacity(0.4);
  return el
    .on_hover(onHover)
    .hover((s) => s.bg(t.hover))
    .on_click(onClick);
}

function titleRow(t, lead, label, trail) {
  return h_flex()
    .h(28)
    .flex_none()
    .gap(GAP)
    .items_center()
    .child(lead)
    .child(
      div().flex_1().truncate().text_size(13).font_semibold().text_color(t.foreground).child(label)
    )
    .child(trail);
}

export const MENUS = [
  { tab: "team", label: "Team", edge: "left" },
  { tab: "map", label: "Map", edge: "right" },
  { tab: "trainer", label: "Trainer", edge: "right" },
  { tab: "camp", label: "Camp", edge: "right" },
];
const LABELS = Object.fromEntries(MENUS.map(({ tab, label }) => [tab, label]));

export class Picker {
  #opened = false;

  constructor({
    kinds,
    manifest,
    team,
    onPick,
    onRandom,
    onReset,
    squadOf = null,
    hiddenOf = noop,
    onDraw = noop,
    mapMenu = () => NO_MENU,
    onMap = noop,
    onMapDefault = noop,
    trainerMenu = () => NO_MENU,
    onTrainer = noop,
    onTrainerDefault = noop,
    campMenu = () => NO_MENU,
    onCamp = noop,
    onCampDefault = noop,
    onHover = noop,
  }) {
    this.kinds = kinds;
    this.manifest = manifest;
    this.team = team;
    this.onPick = onPick;
    this.onRandom = onRandom;
    this.onReset = onReset;
    this.squadOf = squadOf;
    this.hiddenOf = hiddenOf;
    this.onDraw = onDraw;
    this.harness = DEFAULT_ID;
    this.mapMenu = mapMenu;
    this.onMap = onMap;
    this.onMapDefault = onMapDefault;
    this.trainerMenu = trainerMenu;
    this.onTrainer = onTrainer;
    this.onTrainerDefault = onTrainerDefault;
    this.campMenu = campMenu;
    this.onCamp = onCamp;
    this.onCampDefault = onCampDefault;
    this.onHover = onHover;
    this.hovers = new Set();
    this.tab = null;
    this.view = "kinds";
    this.target = null;
    this.shown = [];
    this.filters = { trainer: DEFAULT_FILTERS };
    this.scrolls = Object.fromEntries(
      Object.keys(CHOICE_VIEWS).map((tab) => [tab, VirtualListScrollHandle.new()])
    );
    this.input = InputState.new({ placeholder: "Search by name or number" });
    trackText(this.input);
    this.input.on("change", (_event, cx) => {
      this.shown = this.speciesMatching(this.input.value());
      cx.notify();
    });
  }

  get isOpen() {
    return this.#opened;
  }

  get squad() {
    return this.squadOf?.(this.harness) ?? { kinds: this.kinds, team: this.team };
  }

  speciesMatching(query) {
    return filterSpecies(this.manifest, query, this.hiddenOf(this.harness));
  }

  showSquad(id, cx) {
    this.harness = id;
    cx.notify();
  }

  open(tab) {
    this.#opened = true;
    this.tab = tab;
    this.view = "kinds";
    this.target = null;
    this.revealChoice();
  }

  revealChoice() {
    const spec = this.choiceSpec();
    if (!spec) return;
    const menu = spec.menu();
    this.scrolls[this.tab].scroll_to_item(
      revealIndex(this.choiceItems(spec, menu), menu),
      "center"
    );
  }

  choiceItems(spec, menu) {
    const filters = this.filters[this.tab];
    const rows = filters ? filterRows(menu.rows, filters, menu.choice) : menu.rows;
    return sectionItems(rows, spec.order);
  }

  setFilter(key, value, cx) {
    this.filters = { ...this.filters, [this.tab]: applyFilter(this.filters[this.tab], key, value) };
    this.revealChoice();
    cx.notify();
  }

  openGames(cx) {
    this.view = "games";
    cx.notify();
  }

  chooseGame(key, cx) {
    this.view = "kinds";
    this.setFilter("game", key, cx);
  }

  close() {
    dropText(this.input);
    this.#opened = false;
    this.tab = null;
    this.view = "kinds";
    this.target = null;
    this.hovers.clear();
  }

  dismiss(cx) {
    this.close();
    cx.notify();
  }

  finish(handler, key, cx) {
    handler(key, cx);
    this.close();
    cx.notify();
  }

  chooseMap(key, cx) {
    this.finish(this.onMap, key, cx);
  }

  chooseTrainer(key, cx) {
    this.finish(this.onTrainer, key, cx);
  }

  chooseCamp(key, cx) {
    this.finish(this.onCamp, key, cx);
  }

  choiceSpec() {
    const specs = {
      map: {
        ...CHOICE_VIEWS.map,
        menu: () => this.mapMenu(),
        pick: (key, cx) => this.chooseMap(key, cx),
        makeDefault: (cx) => this.onMapDefault(cx),
      },
      trainer: {
        ...CHOICE_VIEWS.trainer,
        menu: () => this.trainerMenu(),
        pick: (key, cx) => this.chooseTrainer(key, cx),
        makeDefault: (cx) => this.onTrainerDefault(cx),
      },
      camp: {
        ...CHOICE_VIEWS.camp,
        menu: () => this.campMenu(),
        pick: (key, cx) => this.chooseCamp(key, cx),
        makeDefault: (cx) => this.onCampDefault(cx),
      },
    };
    return specs[this.tab];
  }

  hoverOf(id) {
    this.hovers.add(id);
    return (hovered, cx) => this.onHover(id, hovered, cx);
  }

  chooseKind(kind, cx) {
    const { team, kinds } = this.squad;
    if (team.random || !kinds[kind]) return;
    this.target = kind;
    this.view = "species";
    this.input.set_value("");
    this.shown = this.speciesMatching("");
    cx.timer.after(FOCUS_DELAY_MS, () => this.input.focus());
    cx.notify();
  }

  back(cx) {
    this.view = "kinds";
    this.target = null;
    cx.notify();
  }

  choose(id, cx) {
    if (this.target !== null) this.onPick(this.target, id, this.harness);
    this.back(cx);
  }

  keyDown(event, cx) {
    if (!BACK_VIEWS.has(this.view) || event.key !== "escape") return;
    cx.stop_propagation();
    this.back(cx);
  }

  render(t, zone, look) {
    this.hovers.clear();
    if (!this.#opened) return div();
    const size = panelSize(zone);
    const panel = panelShell(
      ownsWheel(v_flex()).id("pokecode-picker").flex_none().w(size.width).h(size.height).gap(GAP),
      t,
      paintOf(look),
      size
    )
      .on_mouse_down("left", shield)
      .on_mouse_down_out((_event, cx) => this.dismiss(cx))
      .on_key_down((event, cx) => this.keyDown(event, cx));
    if (this.view === "species") return this.speciesView(panel, t);
    if (this.view === "games") return this.gamesView(panel, t);
    if (CHOICE_VIEWS[this.tab]) return this.choiceView(panel, t, this.choiceSpec());
    return this.kindsView(panel, t, paintOf(look));
  }

  teamHeader(t) {
    if (this.harness !== DEFAULT_ID) return this.header(t, null);
    return this.header(
      t,
      button(
        t,
        "picker-reset",
        "Reset to defaults",
        (_event, cx) => {
          this.onReset();
          cx.notify();
        },
        this.hoverOf("reset")
      )
    );
  }

  drawButton(t) {
    return button(
      t,
      "picker-draw",
      "Draw again",
      (_event, cx) => {
        this.onDraw(this.harness);
        cx.notify();
      },
      this.hoverOf("draw")
    );
  }

  kindsView(panel, t, paint) {
    const { team, kinds } = this.squad;
    const random = team.random;
    const rows = kindRows(kinds, this.manifest);
    const label = random ? t.dim : t.accent;
    return panel
      .child(this.teamHeader(t))
      .when(this.squadOf !== null, (el) =>
        el.child(
          teamSwitch(t, {
            shown: this.harness,
            paint,
            onPick: (id, cx) => this.showSquad(id, cx),
            hoverOf: (id) => this.hoverOf(id),
          })
        )
      )
      .child(this.randomRow(t))
      .when(this.squadOf !== null && !random, (el) => el.child(drawRow(t, this.drawButton(t))))
      .child(
        uniform_list(
          "picker-kinds",
          rows.length,
          (index) => rows[index].key,
          (range) =>
            rows.slice(range.start, range.end).map((row) =>
              h_flex()
                .id(`picker-kind-${row.key}`)
                .h(KIND_ROW)
                .px(6)
                .gap(10)
                .items_center()
                .when(random, (el) => el.opacity(0.6))
                .when(!random, (el) => el.hover((item) => item.bg(t.hover)))
                .child(box(t, row.thumb))
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .child(div().truncate().text_size(12).text_color(t.foreground).child(row.label))
                    .child(div().truncate().text_size(11).text_color(t.muted).child(row.name))
                )
                .child(div().flex_none().text_size(11).text_color(label).child("Change"))
            )
        )
          .flex_1()
          .min_h(0)
          .on_hover(this.hoverOf("kinds"))
          .on_item_click((kind, cx) => this.chooseKind(kind, cx))
      );
  }

  header(t, extra) {
    const close = button(
      t,
      "picker-close",
      "Close",
      (_event, cx) => this.dismiss(cx),
      this.hoverOf("close")
    );
    return h_flex()
      .h(28)
      .flex_none()
      .gap(GAP)
      .items_center()
      .child(
        div()
          .flex_1()
          .truncate()
          .text_size(13)
          .font_semibold()
          .text_color(t.foreground)
          .child(LABELS[this.tab])
      )
      .when(Boolean(extra), (el) => el.child(extra))
      .child(close);
  }

  choiceView(panel, t, spec) {
    const menu = spec.menu();
    const items = this.choiceItems(spec, menu);
    const keys = new Set(menu.rows.map((row) => row.key));
    const same = menu.choice === menu.fallback;
    return panel
      .child(this.header(t, null))
      .when(Boolean(spec.filtered), (el) => el.child(this.filterBar(t)))
      .child(this.pinnedRow(t, spec, menu))
      .child(
        div()
          .relative()
          .flex_1()
          .min_h(0)
          .when(items.length === 0 && Boolean(spec.empty), (el) =>
            el.child(div().p(8).text_size(12).text_color(t.dim).child(spec.empty))
          )
          .when(items.length > 0, (el) =>
            el
              .child(
                v_virtual_list(
                  spec.list,
                  items.length,
                  items.map((item) => (item.kind === "section" ? SECTION_ROW : MAP_ROW)),
                  (index) => items[index].key,
                  (range) =>
                    items.slice(range.start, range.end).map((item) => this.listItem(t, item, menu))
                )
                  .size_full()
                  .track_scroll(this.scrolls[this.tab])
                  .on_hover(this.hoverOf(spec.hover))
                  .on_item_click((key, cx) => {
                    if (keys.has(key)) spec.pick(key, cx);
                  })
              )
              .child(Scrollbar.vertical(spec.list).absolute().inset_0())
          )
      )
      .child(
        h_flex()
          .h(32)
          .flex_none()
          .gap(GAP)
          .items_center()
          .child(
            div()
              .flex_1()
              .truncate()
              .text_size(11)
              .text_color(t.muted)
              .child(`New chats start on ${choiceName(menu.rows, menu.fallback)}`)
          )
          .child(
            button(
              t,
              spec.button,
              "Use as default for new chats",
              (_event, cx) => {
                spec.makeDefault(cx);
                cx.notify();
              },
              this.hoverOf(spec.hoverDefault),
              !same
            )
          )
      );
  }

  filterBar(t) {
    const state = this.filters[this.tab];
    const game = state.game === ALL ? ALL_GAMES : state.game;
    return v_flex()
      .flex_none()
      .gap(6)
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .child(
            button(
              t,
              "picker-filter-walks",
              WALKS_LABEL,
              (_event, cx) => this.setFilter("walks", !state.walks, cx),
              this.hoverOf("filter-walks"),
              true,
              state.walks
            )
          )
          .child(
            button(
              t,
              "picker-filter-game",
              `Game: ${game}`,
              (_event, cx) => this.openGames(cx),
              this.hoverOf("filter-game"),
              true,
              state.game !== ALL
            )
              .flex_1()
              .min_w(0)
              .truncate()
          )
      )
      .child(
        h_flex()
          .flex_wrap()
          .gap(6)
          .children(
            TRAINER_CATEGORIES.map(({ key, label }) =>
              button(
                t,
                `picker-filter-category-${key}`,
                label,
                (_event, cx) => this.setFilter("category", key, cx),
                this.hoverOf(`filter-category-${key}`),
                true,
                state.category === key
              )
            )
          )
      );
  }

  pinnedRow(t, spec, menu) {
    const row = { key: RANDOM, name: "Random", note: spec.randomNote, thumb: null };
    return this.choiceRow(t, row, menu, PINNED_ROW, spec.pinned)
      .on_hover(this.hoverOf(spec.hover))
      .on_click((_event, cx) => spec.pick(RANDOM, cx));
  }

  listItem(t, item, menu) {
    if (item.kind === "section") return this.sectionHeader(t, item);
    return this.choiceRow(t, item, menu, MAP_ROW, `picker-choice-${item.key}`);
  }

  sectionHeader(t, item) {
    return h_flex()
      .h(SECTION_ROW)
      .px(6)
      .pb(2)
      .gap(GAP)
      .items_end()
      .child(
        div().flex_1().truncate().text_size(11).font_semibold().text_color(t.dim).child(item.label)
      )
      .child(div().flex_none().text_size(11).text_color(t.dim).child(String(item.count)));
  }

  choiceRow(t, row, menu, height, id) {
    const chosen = row.key === menu.choice;
    const showing = row.key === menu.shown;
    const hasNote = Boolean(row.note);
    return h_flex()
      .id(id)
      .h(height)
      .flex_none()
      .px(6)
      .gap(10)
      .items_center()
      .rounded(6)
      .when(chosen, (el) => el.bg(t.selected))
      .hover((el) => el.bg(chosen ? t.selected : t.hover))
      .child(this.thumbBox(t, row, height - THUMB_MARGIN))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(div().truncate().text_size(12).text_color(t.foreground).child(row.name))
          .when(hasNote, (el) =>
            el.child(div().truncate().text_size(11).text_color(t.muted).child(row.note))
          )
      )
      .when(chosen, (el) =>
        el.child(div().flex_none().text_size(11).text_color(t.accent).child("Chosen"))
      )
      .when(showing && !chosen, (el) =>
        el.child(div().flex_none().text_size(11).text_color(t.dim).child("Showing"))
      );
  }

  thumbBox(t, row, height) {
    const random = {
      file: spritePath("icons", "random.png"),
      left: (THUMB.width - RANDOM_ICON) / 2,
      top: (height - RANDOM_ICON) / 2,
      width: RANDOM_ICON,
      height: RANDOM_ICON,
    };
    return cropped(t, { width: THUMB.width, height }, row.thumb ?? random);
  }

  randomRow(t) {
    const on = this.squad.team.random;
    return h_flex()
      .h(28)
      .flex_none()
      .gap(GAP)
      .items_center()
      .child(image(spritePath("icons", "random.png")).flex_none().w(24).h(24))
      .child(
        div()
          .flex_1()
          .truncate()
          .text_size(12)
          .text_color(t.foreground)
          .child("Random on every open")
      )
      .when(on, (el) =>
        el.child(
          button(
            t,
            "picker-shuffle",
            "Shuffle now",
            (_event, cx) => {
              this.onRandom(true, this.harness);
              cx.notify();
            },
            this.hoverOf("shuffle")
          )
        )
      )
      .child(
        Switch.new("picker-random")
          .accessibility_label("Random on every open")
          .checked(on)
          .flex_none()
          .w(36)
          .h(20)
          .rounded(10)
          .p(2)
          .flex()
          .on_hover(this.hoverOf("random"))
          .bg(on ? t.accent : t.hover)
          .when(on, (el) => el.justify_end())
          .on_click((_event, cx) => {
            this.onRandom(!on, this.harness);
            cx.notify();
          })
          .child(
            div()
              .w(16)
              .h(16)
              .rounded(8)
              .bg(on ? t.accent_foreground : t.muted)
          )
      );
  }

  gamesView(panel, t) {
    const menu = this.trainerMenu();
    const { all, items } = gameOptions(menu.rows, this.filters.trainer, menu.games ?? []);
    const rows = [{ key: ALL, label: ALL_GAMES, count: all }, ...items];
    const chosen = this.filters.trainer.game;
    return panel
      .child(
        titleRow(
          t,
          button(t, "picker-back", "Back", (_event, cx) => this.back(cx), this.hoverOf("back")),
          "Game",
          div()
        )
      )
      .child(
        uniform_list(
          "picker-games",
          rows.length,
          (index) => rows[index].key,
          (range) =>
            rows.slice(range.start, range.end).map((row) =>
              h_flex()
                .id(`picker-game-${row.key}`)
                .h(GAME_ROW)
                .px(6)
                .gap(10)
                .items_center()
                .rounded(6)
                .when(row.key === chosen, (item) => item.bg(t.selected))
                .hover((item) => item.bg(row.key === chosen ? t.selected : t.hover))
                .child(
                  div().flex_1().truncate().text_size(12).text_color(t.foreground).child(row.label)
                )
                .child(
                  div()
                    .flex_none()
                    .text_size(11)
                    .text_color(row.key === chosen ? t.accent : t.dim)
                    .child(String(row.count))
                )
            )
        )
          .flex_1()
          .min_h(0)
          .on_hover(this.hoverOf("games"))
          .on_item_click((key, cx) => this.chooseGame(key, cx))
      );
  }

  speciesView(panel, t) {
    const rows = this.shown;
    const { kinds } = this.squad;
    const current = kinds[this.target]?.id ?? null;
    return panel
      .child(
        titleRow(
          t,
          button(t, "picker-back", "Back", (_event, cx) => this.back(cx), this.hoverOf("back")),
          kinds[this.target]?.label ?? "",
          div()
        )
      )
      .child(
        div()
          .h(32)
          .flex_none()
          .px(8)
          .border(1)
          .border_color(t.input)
          .rounded(6)
          .child(Input.new(this.input).size_full().text_size(13).text_color(t.foreground))
      )
      .when(rows.length === 0, (el) =>
        el.child(div().p(8).text_size(12).text_color(t.dim).child("No species match"))
      )
      .when(rows.length > 0, (el) =>
        el.child(
          uniform_list(
            "picker-species",
            rows.length,
            (index) => rows[index].id,
            (range) =>
              rows.slice(range.start, range.end).map((row) =>
                h_flex()
                  .id(`picker-species-${row.id}`)
                  .h(SPECIES_ROW)
                  .px(6)
                  .gap(10)
                  .items_center()
                  .rounded(6)
                  .when(row.id === current, (item) => item.bg(t.selected))
                  .hover((item) => item.bg(row.id === current ? t.selected : t.hover))
                  .child(box(t, thumbOf(this.manifest, row.id)))
                  .child(
                    div().flex_1().truncate().text_size(12).text_color(t.foreground).child(row.name)
                  )
                  .child(div().flex_none().text_size(11).text_color(t.dim).child(row.dex))
              )
          )
            .flex_1()
            .min_h(0)
            .on_hover(this.hoverOf("species"))
            .on_item_click((id, cx) => this.choose(id, cx))
        )
      );
  }
}
