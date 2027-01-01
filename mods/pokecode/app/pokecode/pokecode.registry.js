import { run } from "herdr";
import { PILL_VIEW } from "../../features/hud/hud.model.js";
import { openView, setChat, setSidebar, showTabMenu, showPicker } from "./controllers/pages.js";
import { playRadioAll, toggleRadio, refreshRadio } from "./controllers/radio.js";
import { openKindPicker, toggleMenu } from "./controllers/menu.js";
import { toggleBench } from "./controllers/bench.js";
import { newClaudeTab } from "./controllers/chats.js";
import { toggleTerminal } from "./controllers/terminal-tabs.js";
import { askClaude } from "./controllers/open-chat.js";
import { toggleUsage } from "./controllers/usage.js";
import { toggleProgress } from "./controllers/progress.js";
import { nextSidebar } from "./pokecode.model.js";
import { noop } from "./utils/noop.js";

const VIEW_ACTIONS = Object.fromEntries(
  Object.entries(PILL_VIEW).map(([kind, view]) => [kind, (pc) => openView(pc, view)])
);

export const START_ACTIONS = {
  ...VIEW_ACTIONS,
  team: (pc) => pc.game.picker.open("team"),
  map: (pc) => pc.game.picker.open("map"),
  trainer: (pc) => pc.game.picker.open("trainer"),
  "zoom-in": (pc) => pc.game.zoom(1, pc.cx),
  "zoom-out": (pc) => pc.game.zoom(-1, pc.cx),
  home: (pc) => pc.game.home(pc.cx),
  usage: (pc) => pc.showPage("usage"),
  radio: (pc) => pc.showPage("radio"),
  "radio-all": (pc) => playRadioAll(pc),
  theme: (pc) => pc.toggleLook("mode"),
  style: (pc) => pc.toggleLook("style"),
  sound: (pc) => pc.toggleLook("sound"),
  settings: () => run("app.settings", {}),
  "default-space": (pc) => pc.openSpacePicker(),
  frames: (pc) => pc.openFrameKinds(0),
  paper: (pc) => openKindPicker(pc, "paper"),
  chat: (pc) => setChat(pc, true),
};

export const COMMANDS = {
  chat: (pc) => setChat(pc, !pc.ui.open),
  bench: (pc) => toggleBench(pc),
  sidebar: (pc) => setSidebar(pc, nextSidebar(pc.ui.sidebar)),
  history: (pc) => pc.showHistory(),
  "tab-menu": (pc) => showTabMenu(pc),
  model: (pc) => showPicker(pc, "model"),
  effort: (pc) => showPicker(pc, "effort"),
  "new-chat": (pc) => newClaudeTab(pc),
  "show-terminal": (pc) => pc.showTerminal(),
  "show-chat": (pc) => pc.showTabChat(),
  "toggle-terminal": (pc) => toggleTerminal(pc),
  "ask-claude": (pc) => askClaude(pc),
  menu: (pc) => toggleMenu(pc),
  usage: (pc) => toggleUsage(pc),
  progress: (pc) => toggleProgress(pc),
  radio: (pc) => toggleRadio(pc),
  "radio-next": (pc) => pc.radioWire?.radio.next(),
  "radio-prev": (pc) => pc.radioWire?.radio.prev().catch(noop),
  "radio-refresh": (pc) => refreshRadio(pc),
  "radio-all": (pc) => playRadioAll(pc),
  "zoom-in": (pc) => pc.game.zoom(1, pc.cx),
  "zoom-out": (pc) => pc.game.zoom(-1, pc.cx),
  "zoom-reset": (pc) => pc.game.reset(pc.cx),
  "motion-debug": (pc) => pc.game.motionDebug(pc.cx),
  home: (pc) => pc.game.home(pc.cx),
  theme: (pc) => pc.toggleLook("mode"),
  style: (pc) => pc.toggleLook("style"),
  sound: (pc) => pc.toggleLook("sound"),
  ...VIEW_ACTIONS,
};
