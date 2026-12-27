/** @import { PokeCode } from "../pokecode.js" */
import { settings } from "herdr";
import { radioMuted } from "../../../features/radio/controllers/wire.js";
import { pillText } from "../../../features/radio/components/page/page.model.js";
import { noop } from "../utils/noop.js";
import { touch } from "./frame.js";

/** @param {PokeCode} shell */
export function toggleRadio(shell) {
  if (shell.ui.open && shell.page === "radio") {
    shell.showPage("chat");
    return;
  }
  shell.showPage("radio");
}

/** @param {PokeCode} shell */
export function playRadioAll(shell) {
  shell.radioWire?.open();
  shell.radioWire?.radio.playAll();
}

/** @param {PokeCode} shell */
export function refreshRadio(shell) {
  shell.radioWire?.refresh().catch(noop);
}

/** @param {PokeCode} shell */
export function radioShown(shell) {
  return shell.ui.open && shell.page === "radio";
}

/** @param {PokeCode} shell */
export function radioChanged(shell) {
  shell.radioSeq += 1;
  touch(shell);
}

/** @param {PokeCode} shell */
export function syncRadio(shell, hovering = false) {
  if (shell.radioWire === null) return;
  shell.radioWire.sync({
    muted: radioMuted(shell.look, settings()),
    working: shell.game.helpersWorking(),
  });
  if (!shell.clock.shown()) return;
  if (!hovering && !radioShown(shell) && !shell.island.shown()) return;
  shell.radioWire.open();
  shell.radioWire
    .poll()
    .then((changed) => {
      if (changed) radioChanged(shell);
    })
    .catch(noop);
}

/** @param {PokeCode} shell */
export function radioProps(shell) {
  const wire = shell.radioWire;
  if (wire === null) return null;
  return {
    view: wire.view(),
    status: wire.status(),
    folder: wire.folder,
    denied: wire.denied(),
    thumbOf: wire.thumbOf,
    map: wire.map,
    ui: wire.ui(),
    handlers: shell.radioHandlers,
  };
}

/** @param {PokeCode} shell */
export function makeRadioHandlers(shell) {
  const radio = () => shell.radioWire.radio;
  return {
    prev: () => radio().prev().catch(noop),
    playPause: () => radio().playPause(),
    next: () => radio().next(),
    playAll: () => radio().playAll(),
    setShuffle: (on) => radio().setShuffle(on),
    setMode: (mode) => radio().setMode(mode),
    setVolume: (level) => radio().setVolume(level),
    stepVolume: (steps) => radio().stepVolume(steps),
    toggle: (kind, key) => radio().toggle(kind, key),
    clear: (kind) => radio().clear(kind),
    refresh: () => refreshRadio(shell),
    panel: (id, on) => {
      shell.radioWire.setPanel(id, on);
      radioChanged(shell);
    },
    cursor: (id) => {
      shell.radioWire.setCursor(id);
      radioChanged(shell);
    },
    focused: () => radioChanged(shell),
  };
}

/** @param {PokeCode} shell */
export function radioPill(shell) {
  if (shell.radioWire === null) return null;
  return pillText(shell.radioWire.view());
}
