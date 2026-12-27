import { MESSAGES } from "../../../features/radio/utils/copy.js";
import {
  MAP_LABEL,
  SOUND_LABEL,
  STYLE_LABEL,
  THEME_LABEL,
} from "../../../features/start-menu/start-menu.constants.js";

export const PILL_LABELS = Object.freeze({
  resetZoom: "Reset zoom",
  showChat: "Show chat",
  newClaudeTab: "New Claude tab",
});

const command = (id, label, key = id) => ({ id, label, via: "command", key });
const start = (id, label) => ({ id, label, via: "start", key: id });

const PLAY_BY_PAUSED = { true: MESSAGES.play, false: MESSAGES.pause };

const ITEMS_BY_KIND = {
  radio: (_look, pill) => [
    {
      id: "play-pause",
      label: PLAY_BY_PAUSED[pill.radio?.paused === true],
      via: "radio",
      key: "playPause",
    },
    command("next", MESSAGES.next, "radio-next"),
    command("previous", MESSAGES.previous, "radio-prev"),
    { id: "open-radio", label: MESSAGES.openRadio, via: "hud", key: "radioPage" },
  ],
  theme: (look) => [
    start("theme", THEME_LABEL[look.mode] ?? THEME_LABEL.dark),
    start("style", STYLE_LABEL[look.style] ?? STYLE_LABEL.glass),
    start("sound", look.sound ? SOUND_LABEL.on : SOUND_LABEL.off),
  ],
  home: () => [
    command("home", MAP_LABEL.home),
    command("zoom-in", MAP_LABEL.zoomIn),
    command("zoom-out", MAP_LABEL.zoomOut),
    command("zoom-reset", PILL_LABELS.resetZoom),
  ],
  chat: () => [start("chat", PILL_LABELS.showChat), command("new-chat", PILL_LABELS.newClaudeTab)],
};

/**
 * @param {{ kind: string, radio?: { paused: boolean } | null }} pill
 * @param {{ mode?: string, style?: string, sound?: boolean }} look
 */
export function pillMenu(pill, look) {
  return ITEMS_BY_KIND[pill.kind]?.(look ?? {}, pill) ?? [];
}
