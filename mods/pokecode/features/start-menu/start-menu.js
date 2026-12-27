import { div, image } from "gpui-kit";
import { Input, v_flex } from "gpui-base";
import { footerHints, glyph, inFont, paintOf } from "../../shared/ui/bands.js";
import { LAST_USED, PATH_WIDTH } from "../sidebar/utils/default-space.js";
import { ownsWheel, shield } from "../../shared/ui/glass.js";
import { hintsFor } from "../../shared/utils/hints.js";
import {
  ROW_GAP,
  ROW_PAD_X,
  divider,
  hasOwnIcon,
  iconFile,
  menuLabel,
  menuRow,
  moveCursor,
} from "../../shared/ui/menu.js";
import { NO_PAPER, PAPER, choiceLabel, kindOf } from "../../shared/theme/frame-kinds.js";
import { insetsOf, kindPreview, stylePanel } from "../../shared/ui/style-kit.js";
import { DEFAULT_LOOK, SIZES, TYPE } from "../../shared/theme/tokens.js";
import { MAP_LABEL, SOUND_LABEL, STYLE_LABEL, THEME_LABEL } from "./start-menu.constants.js";
import { frameGrid } from "./components/frame-grid/frame-grid.view.js";
import { gridKey, wheelPixels } from "./components/frame-grid/frame-grid.js";

export const START_MENU_GROUPS = ["game", "workbench", "settings"];

const ICON_NATIVE = [32, 32];
const MENU_PAD_Y = 4;
const NOTE_WIDTH = 100;
const FIELD_PAD = 6;

const GAME = [
  { key: "team", label: "Team", icon: "team" },
  { key: "map", label: "Map", icon: "map" },
  { key: "trainer", label: "Trainer", icon: "trainer" },
  { key: "camp", label: "Camp", icon: "camp", needs: "camp" },
  { key: "zoom-in", label: MAP_LABEL.zoomIn, icon: "zoom" },
  { key: "zoom-out", label: MAP_LABEL.zoomOut, icon: "zoom" },
  { key: "home", label: MAP_LABEL.home, icon: "home" },
  { key: "radio", label: "Radio", icon: "radio" },
  { key: "radio-all", label: "Play all", icon: "radio" },
];

const WORKBENCH = [
  { key: "files", label: "Files", icon: "files" },
  { key: "changes", label: "Changes", icon: "changes" },
  { key: "gallery", label: "Gallery", icon: "gallery" },
  { key: "prs", label: "PRs", icon: "prs" },
  { key: "containers", label: "Containers", icon: "containers" },
  { key: "usage", label: "Usage", icon: "card" },
];

const THEME_GLYPH = { dark: "sun", light: "moon" };

function settingsEntries(look, defaultSpace) {
  return [
    {
      key: "theme",
      label: THEME_LABEL[look.mode] ?? THEME_LABEL.dark,
      icon: null,
      glyph: THEME_GLYPH[look.mode] ?? THEME_GLYPH.dark,
    },
    { key: "style", label: STYLE_LABEL[look.style] ?? STYLE_LABEL.glass, icon: null },
    { key: "frames", label: "Frames", icon: null },
    {
      key: "paper",
      label: `Paper: ${choiceLabel(PAPER, look.frames?.paper ?? NO_PAPER)}`,
      icon: null,
    },
    { key: "sound", label: look.sound ? SOUND_LABEL.on : SOUND_LABEL.off, icon: null },
    { key: "default-space", label: `Default space: ${defaultSpace}`, icon: null },
    { key: "settings", label: "Settings", icon: null },
  ];
}

export function startMenuEntries(context = {}) {
  const look = { ...DEFAULT_LOOK, ...context.look };
  const extras = context.extras ?? [];
  const groups = {
    game: GAME,
    workbench: WORKBENCH,
    settings: settingsEntries(look, context.defaultSpace ?? LAST_USED),
  };
  return START_MENU_GROUPS.flatMap((group) => {
    const own = groups[group].filter((entry) => !entry.needs || context[entry.needs]);
    const added = extras.filter((entry) => (entry.group ?? "workbench") === group);
    return [...own, ...added].map((entry) => ({ icon: null, glyph: null, ...entry, group }));
  });
}

export function startMenuKey(index, event, count) {
  if (event.key === "enter") return { index, action: "select" };
  if (event.key === "escape") return { index, action: "close" };
  return { index: moveCursor(index, event.key, count), action: null };
}

function nativeSize(name, sizes) {
  if (hasOwnIcon(name)) return ICON_NATIVE;
  return sizes[name] ?? ICON_NATIVE;
}

export function iconBox(name, sizes = {}) {
  const [native, high] = nativeSize(name, sizes);
  const slot = SIZES.startMenu.icon;
  const scale = slot / Math.max(native, high);
  const width = Math.round(native * scale);
  const height = Math.round(high * scale);
  return {
    file: iconFile(name),
    width,
    height,
    left: Math.round((slot - width) / 2),
    top: Math.round((slot - height) / 2),
  };
}

function iconSlot(entry, paint, sizes) {
  const slot = div().relative().flex_none().w(SIZES.startMenu.icon).h(SIZES.startMenu.icon);
  if (entry.icon) {
    const box = iconBox(entry.icon, sizes);
    return slot.child(
      image(box.file).absolute().left(box.left).top(box.top).w(box.width).h(box.height)
    );
  }
  if (!entry.glyph) return slot;
  const [width, height] = SIZES.glyph.mode;
  const room = SIZES.startMenu.icon;
  return slot.child(
    glyph(entry.glyph, [width, height], paint.t.t1)
      .absolute()
      .left((room - width) / 2)
      .top((room - height) / 2)
  );
}

function menuNote(note, paint) {
  return inFont(div(), paint.fonts.pixel)
    .flex_none()
    .max_w(NOTE_WIDTH)
    .truncate()
    .text_size(TYPE.pixel.menu)
    .text_color(paint.t.t3)
    .child(note);
}

function row(entry, at, state, handlers, paint) {
  const place = at + (state.offset ?? 0);
  const spec = {
    id: `start-menu-${entry.key}`,
    selected: place === state.index,
    look: state.look,
    onHover: (_event, cx) => handlers.move(place, cx),
    onClick: (_event, cx) => handlers.select(entry, cx),
  };
  return menuRow(spec, paint)
    .when(entry.bare !== true, (el) => el.child(iconSlot(entry, paint, state.iconSizes)))
    .when(entry.preview !== undefined, (el) =>
      el.child(kindPreview(kindOf(entry.preview.kind), entry.preview.id, paint))
    )
    .child(menuLabel(entry.label, paint))
    .when(Boolean(entry.note), (el) => el.child(menuNote(entry.note, paint)));
}

function fieldBody(field, handlers, paint) {
  const { t } = paint;
  const frame = inFont(div(), paint.fonts.body)
    .id("start-menu-path-field")
    .flex_none()
    .h(SIZES.startMenu.row)
    .px(FIELD_PAD)
    .rounded(SIZES.radius.chip)
    .bg(t.input)
    .border(1)
    .border_color(field.error === null ? t.blue : t.red)
    .on_key_down((event, keys) => {
      if ((event.keystroke ?? event.key) !== "escape") return;
      keys.stop_propagation();
      handlers.back(keys);
    })
    .child(Input.new(field.input).size_full().text_size(TYPE.body.name).text_color(t.t1));
  const note = inFont(div(), paint.fonts.pixel)
    .flex_none()
    .h(SIZES.startMenu.row - ROW_GAP)
    .px(FIELD_PAD)
    .items_center()
    .truncate()
    .text_size(TYPE.pixel.menu)
    .text_color(field.error === null ? t.t3 : t.red)
    .child(field.error ?? field.hint);
  return v_flex().py(MENU_PAD_Y).px(ROW_PAD_X).gap(ROW_GAP).child(frame).child(note);
}

function body(state, handlers, paint) {
  if (state.grid) return frameGrid(state, handlers, paint);
  if (state.field) return fieldBody(state.field, handlers, paint);
  return v_flex()
    .py(MENU_PAD_Y)
    .px(ROW_PAD_X)
    .children(rowsOf(state, handlers, paint));
}

function rowsOf(state, handlers, paint) {
  const out = [];
  state.entries.forEach((entry, at) => {
    const previous = state.entries[at - 1];
    if (at > 0 && previous.group !== entry.group) out.push(divider(paint));
    out.push(row(entry, at, state, handlers, paint));
  });
  return out;
}

export function renderStartMenu(state, handlers) {
  const paint = paintOf(state.look);
  if (!paint) return div();
  const room = insetsOf(paint.style, paint.frame);
  const width =
    (state.grid?.width ?? (state.field ? PATH_WIDTH : SIZES.startMenu.width)) +
    room.left +
    room.right;
  const menu = stylePanel(v_flex().id("start-menu"), paint, {
    token: "glassChat",
    radius: SIZES.radius.card,
    width,
  })
    .flex_none()
    .w(width)
    .when(Boolean(state.focus), (el) => el.track_focus(state.focus))
    .on_mouse_down("left", shield)
    .when(!state.grid, ownsWheel)
    .when(Boolean(state.grid), (el) =>
      el.on_pinch(shield).on_scroll_wheel((event, cx) => {
        cx.stop_propagation();
        handlers.scroll(wheelPixels(event), cx);
      })
    )
    .on_mouse_down_out((event, cx) => handlers.close(cx, event))
    .on_key_down((event, cx) => {
      const next = state.grid
        ? gridKey(state.grid.layout, state.index, event)
        : startMenuKey(state.index, event, state.total ?? state.entries.length);
      const chosen = state.entries[state.index - (state.offset ?? 0)];
      cx.stop_propagation();
      if (next.action === "select" && chosen) handlers.select(chosen, cx);
      if (next.action === "close") (handlers.back ?? handlers.close)(cx);
      if (next.index !== state.index) handlers.move(next.index, cx);
    });
  return menu
    .child(body(state, handlers, paint))
    .child(
      footerHints(
        hintsFor(state.field ? "pathmenu" : "startmenu"),
        state.look,
        SIZES.radius.card - 1
      )
    );
}
