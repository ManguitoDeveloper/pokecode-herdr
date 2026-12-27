/** @import { PokeCode } from "../pokecode.js" */
import { home, panes } from "herdr";
import { menuInset, drawerArgs } from "../utils/props.js";
import {
  pickerWindow,
  pickerEntries,
  PATH_KEY,
  defaultLabel,
  pathEntries,
  PATH_WIDTH,
  pickerIndex,
} from "../../../features/sidebar/utils/default-space.js";
import {
  FRAME_VIEW,
  kindWindow,
  kindOfView,
  choiceGrid,
  kindView,
  draftOf,
} from "../../../features/start-menu/utils/frame-picker.js";
import { startMenuEntries } from "../../../features/start-menu/start-menu.js";
import { menuHeight, drawerRects, onMenuPill } from "../pokecode.model.js";
import {
  FALLBACK_WINDOW,
  followScroll,
  clampScroll,
} from "../../../features/start-menu/components/frame-grid/frame-grid.js";
import { choiceIndex, ISLAND } from "../../../shared/theme/frame-kinds.js";
import { MENU_FOCUS_MS } from "../pokecode.constants.js";
import { knownSpaces } from "./engine-link.js";
import { savedSpace } from "./menu-choice.js";
import { touch } from "./frame.js";

/** @param {PokeCode} shell */
export function menuShown(shell) {
  if (shell.menu.view === "spaces")
    return pickerWindow(
      pickerEntries({ spaces: knownSpaces(shell), home: home(), panes: panes() }),
      shell.menu.index,
      shell.menu.start ?? 0
    );
  if (shell.menu.view === PATH_KEY) return pathShown(shell);
  if (shell.menu.view === FRAME_VIEW)
    return kindWindow(shell.look.frames, shell.menu.index, shell.menu.start ?? 0);
  const kind = kindOfView(shell.menu.view);
  if (kind !== null) return gridShown(shell, kind);
  const extras = [];
  if (!shell.ui.open) extras.push({ key: "chat", label: "Show chat", group: "game" });
  const entries = startMenuEntries({
    look: shell.look ?? undefined,
    extras,
    defaultSpace: defaultLabel(savedSpace(), knownSpaces(shell), panes(), home()),
  });
  return { entries, offset: 0, total: entries.length };
}

/** @param {PokeCode} shell */
function pathShown(shell) {
  const entries = pathEntries();
  const inset = menuInset(shell);
  return {
    entries,
    offset: 0,
    total: entries.length,
    field: { ...shell.folderField.state(), width: PATH_WIDTH },
    box: { width: PATH_WIDTH + inset.width, height: menuHeight(entries, inset.height) },
  };
}

/** @param {PokeCode} shell */
function gridShown(shell, kind) {
  const size = shell.sizeOf() ?? FALLBACK_WINDOW;
  const { free } = drawerRects(size, drawerArgs(shell));
  return choiceGrid(kind.id, shell.look.frames[kind.id], {
    size,
    freeWidth: free.width,
    inset: menuInset(shell),
    scroll: shell.menu.start ?? 0,
  });
}

/** @param {PokeCode} shell */
function followMenu(shell) {
  const shown = menuShown(shell);
  if (shown.grid)
    return followScroll(
      shown.grid.layout,
      shell.menu.index,
      shell.menu.start ?? 0,
      shown.grid.viewHeight
    );
  return shown.offset;
}

/** @param {PokeCode} shell */
function openMenuView(shell, view, index) {
  shell.menu = { open: true, index, view, start: 0 };
  shell.menu = { ...shell.menu, start: followMenu(shell) };
  shell.cx.timer.after(MENU_FOCUS_MS, () => shell.menuFocus.focus());
  touch(shell);
}

/** @param {PokeCode} shell */
export function openSpacePicker(shell) {
  openMenuView(shell, "spaces", pickerIndex(savedSpace(), knownSpaces(shell), panes(), home()));
}

/** @param {PokeCode} shell */
export function openPathField(shell) {
  openMenuView(shell, PATH_KEY, 0);
  shell.folderField.open();
}

/** @param {PokeCode} shell */
export function openFrameKinds(shell, index) {
  openMenuView(shell, FRAME_VIEW, index);
}

/** @param {PokeCode} shell */
export function openKindPicker(shell, kindId) {
  openMenuView(shell, kindView(kindId), choiceIndex(kindId, shell.look.frames[kindId]));
  if (kindId === ISLAND) shell.syncRadio(true);
}

/** @param {PokeCode} shell */
export function previewingIsland(shell) {
  return shell.menu.open && kindOfView(shell.menu.view)?.id === ISLAND;
}

/** @param {PokeCode} shell */
export function leaveChoice(shell, index) {
  if (!previewingIsland(shell) || shell.menu.index !== index) return;
  hoverMenu(shell, choiceIndex(ISLAND, shell.look.frames[ISLAND]));
}

/** @param {PokeCode} shell */
export function moveMenu(shell, index) {
  shell.menu = { ...shell.menu, index };
  if (shell.menu.view !== undefined) shell.menu = { ...shell.menu, start: followMenu(shell) };
  menuMoved(shell);
}

/** @param {PokeCode} shell */
export function hoverMenu(shell, index) {
  shell.menu = { ...shell.menu, index };
  menuMoved(shell);
}

/** @param {PokeCode} shell */
function menuMoved(shell) {
  if (draftOf(shell.menu) === null) {
    shell.cx.notify();
    return;
  }
  touch(shell);
}

/** @param {PokeCode} shell */
export function scrollMenu(shell, pixels) {
  const { grid } = menuShown(shell);
  if (!grid) return;
  shell.menu = {
    ...shell.menu,
    start: clampScroll(grid.layout, grid.scroll + pixels, grid.viewHeight),
  };
  shell.cx.notify();
}

/** @param {PokeCode} shell */
export function toggleMenu(shell) {
  shell.menu = { open: !shell.menu.open, index: 0 };
  shell.sounds?.cue(shell.menu.open ? "menuOpen" : "menuClose");
  shell.game.picker.close();
  if (shell.menu.open) shell.cx.timer.after(MENU_FOCUS_MS, () => shell.menuFocus.focus());
  if (!shell.menu.open) shell.rootFocus.focus();
  touch(shell);
}

/** @param {PokeCode} shell */
export function dismissMenu(shell, point) {
  if (shell.frame !== null && onMenuPill(shell.frame.plan, shell.frame.rects, point)) return;
  closeMenu(shell);
}

/** @param {PokeCode} shell */
export function closeMenu(shell) {
  if (!shell.menu.open) return;
  shell.menu = { open: false, index: 0 };
  shell.sounds?.cue("menuClose");
  shell.rootFocus.focus();
  touch(shell);
}

/** @param {PokeCode} shell */
export function entries(shell) {
  return menuShown(shell).entries;
}
