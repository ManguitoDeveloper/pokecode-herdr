import { appHome, home, panes, readTextFile, window, writeTextFile } from "herdr";
import { exec, hc } from "../../shared/lib/io/commands.js";
import { createWindowTimers } from "../../shared/lib/clock/timers.js";
import { HUD_FOCUS_IDS } from "../../features/hud/components/sprite/sprite.model.js";
import { createIsland } from "../../features/radio/components/island/island.model.js";
import { createZoomToast } from "../../features/hud/controllers/zoom-toast.js";
import { MOD_DIR as POKECODE_DIR } from "../../shared/assets/assets.js";
import { SIZES } from "../../shared/theme/tokens.js";
import { createWindowCues } from "../../features/sounds/controllers/window-cues.js";
import { ALIVE_FILE, PATH_KEY } from "../../features/sidebar/utils/default-space.js";
import { createFolderField } from "../../features/sidebar/controllers/default-field.js";
import { createTermChips } from "../../features/terminal/controllers/chips.js";
import { createActivity } from "../../features/terminal/controllers/activity.js";
import { createGitStat } from "../../shared/lib/git/stat.js";
import { isShellTerminal, createShellRoute } from "../../features/terminal/controllers/shell.js";
import { heldBy } from "../../shared/lib/sessions/claude-tabs.js";
import { createSuggestions } from "../../features/terminal/controllers/suggest.js";
import { createScreenWatch } from "../../features/terminal/controllers/watch.js";
import { createAnswerer } from "../../features/terminal/controllers/answer.js";
import { createTypedAnswerer } from "../../features/terminal/controllers/typed-answer.js";
import { createChanges } from "../../features/hud/hud.model.js";
import { createGuard } from "../../features/bench/guard.js";
import { createDragHub } from "../components/drag/drag.js";
import { mascotClock } from "../../shared/ui/mascot/controllers/clock.js";
import { createKeyProbe } from "./controllers/key-probe.js";
import { chooseFolder } from "./controllers/menu-choice.js";
import { makeWrite, makeRoute, harnessIdAt } from "./controllers/engine-link.js";
import {
  adoptScreen,
  sinceHuman,
  stopScreenWatch,
  screenReason,
  composerReason,
} from "./controllers/screen.js";
import { chatTarget, makeHandlers } from "./controllers/handlers.js";
import { dropRefs, dragChanged, dragMove, dragRelease, dragCancel } from "./controllers/drag.js";
import { makeRadioHandlers, syncRadio } from "./controllers/radio.js";
import { makeBenchHandlers, makeBenchRoot } from "./controllers/bench.js";
import { start } from "./controllers/engine.js";
import { cancelVoice, showPage, sendInbox, showHistory } from "./controllers/pages.js";
import { stampAlive } from "./controllers/tick.js";
import { createWaiting } from "./controllers/typed-wait.js";
import { isReduced, setReduced, toggleLook } from "./controllers/look.js";
import { view, sight, roam, covers, mapCoveredBy, pressOwner } from "./utils/props.js";
import {
  drawerPolicy,
  holdSwap,
  sceneFonts,
  sceneFrames,
  wantsBlur,
  noteWorld,
  noteBackdrop,
  queueGlass,
  queueDock,
  syncGlass,
  glassInner,
} from "./controllers/glass.js";
import { dockSpan, refreshDock } from "./controllers/dock.js";
import { chatLeads, leadIds, active } from "./controllers/active.js";
import {
  menuShown,
  openSpacePicker,
  openPathField,
  openFrameKinds,
  closeMenu,
} from "./controllers/menu.js";
import { sidebarProps, chatProps } from "./controllers/props.js";
import { followedLive, promptItems } from "./controllers/composer-link.js";
import { expectedTab, tabSwitched, tabChanged, syncChildren } from "./controllers/tabs.js";
import { onSize } from "./controllers/frame.js";
import { syncCard, syncUsage } from "./controllers/usage.js";
import { benchKey, command } from "./controllers/commands.js";
import { progressHelpers } from "./controllers/progress.js";
import {
  leaveTerminal,
  showTerminal,
  showTabChat,
  isTerminalAuto,
  openLead,
  openHelper,
} from "./controllers/terminal-tabs.js";
import { agentMenu } from "./controllers/agent-menu.js";
import { guestAt } from "./controllers/guest.js";
import { openSession } from "./controllers/chats.js";
import { icon, layers } from "./components/layers.js";
import { noteZoom } from "./controllers/hud.js";
import { UI_FILE, defaultUi, EMPTY_SCENE, sceneKey } from "./pokecode.model.js";
import { ABSENT_DOCK, freshGate } from "./utils/tab-layout.js";
import { createAskHub } from "./controllers/ask-hub.js";
import { NO_HELD } from "./controllers/held.js";
import { noop } from "./utils/noop.js";

export class PokeCode {
  constructor({ cx, clock, WebSocket, size, changed, game }) {
    this.cx = cx;
    this.clock = clock;
    this.timers = createWindowTimers(clock, window);
    this.WebSocket = WebSocket;
    this.sizeOf = size;
    this.changed = changed;
    this.game = game;
    this.rootFocus = cx.focus_handle();
    this.menuFocus = cx.focus_handle();
    this.hudFocus = new Map(HUD_FOCUS_IDS.map((id) => [id, cx.focus_handle()]));
    this.pillMenu = null;
    this.pillMenuFocus = cx.focus_handle();
    this.hud = { hover: null, press: null };
    this.island = createIsland({
      after: (ms, run) => this.cx.timer.after(ms, run),
      notify: () => this.cx.notify(),
      reduced: () => this.reduced(),
    });
    this.zoomToast = createZoomToast({
      after: (ms, run) => this.cx.timer.after(ms, run),
      notify: () => this.cx.notify(),
      reduced: () => this.reduced(),
    });
    this.ready = false;
    this.building = false;
    this.closed = false;
    this.queued = [];
    this.sounds = null;
    this.walker = null;
    this.look = null;
    this.pokecode = {};
    this.base = `${appHome()}/${POKECODE_DIR}`;
    this.uiPath = `${this.base}/${UI_FILE}`;
    this.keyProbe = createKeyProbe({
      dir: this.base,
      read: readTextFile,
      write: writeTextFile,
      now: () => Date.now(),
      after: (ms, run) => this.cx.timer.after(ms, run),
    });
    this.keyProbe.check();
    this.uiSaved = undefined;
    this.uiHeld = null;
    this.lookTouched = null;
    this.lateReads = [];
    this.configRead = null;
    this.ui = defaultUi(SIZES.chat.width);
    this.windowCues = createWindowCues((event) => this.sounds?.cue(event));
    this.page = this.ui.page;
    this.agent = null;
    this.menu = { open: false, index: 0 };
    this.boot = null;
    this.alive = null;
    this.aliveText = undefined;
    this.alivePath = `${this.base}/${ALIVE_FILE}`;
    this.folderField = createFolderField({
      cx,
      exec,
      home,
      onChoose: (folder) => chooseFolder(this, folder),
      shown: () => this.menu.open && this.menu.view === PATH_KEY,
    });
    this.defaultSettled = false;
    this.defaultWaits = 0;
    this.cardUp = false;
    this.cardOpacity = 0;
    this.dismissedTier = null;
    this.expected = null;
    this.moved = false;
    this.settleTask = null;
    this.swapping = false;
    this.swapTask = null;
    this.sent = { sidebar: null, chat: null, bench: null };
    this.inbox = { seq: 0, action: null, text: null };
    this.inboxSent = 0;
    this.applied = new Map();
    this.closing = new Set();
    this.frame = null;
    this.signature = "";
    this.unsent = null;
    this.benchSignature = "";
    this.benchRoot = makeBenchRoot();
    this.scene = EMPTY_SCENE;
    this.owner = null;
    this.roots = { explorer: null };
    this.sceneSignature = sceneKey(EMPTY_SCENE);
    this.glassDue = null;
    this.dockDue = null;
    this.ticks = 0;
    this.radioWire = null;
    this.radioSeq = 0;
    this.lookSeq = 0;
    this.link = null;
    this.intents = [];
    this.waitingNames = new Map();
    this.seenSpaces = [];
    this.sticky = new Map();
    this.current = null;
    this.focusRule = { tab: null, askOpen: false, docked: false, until: 0 };
    this.visit = null;
    this.terminalNext = null;
    this.installShown = false;
    this.openIssue = null;
    this.binding = null;
    this.hiddenOutage = null;
    this.dock = ABSENT_DOCK;
    this.gate = freshGate();
    this.dockAsk = null;
    this.dockFocus = { tab: null, shown: false };
    this.barSent = "";
    this.piecesSent = "";
    this.barModel = null;
    this.backdrop = null;
    this.backdropText = "null";
    this.gitStat = createGitStat({ exec });
    this.activity = createActivity();
    this.termChips = createTermChips({ exec, stat: this.gitStat });
    this.write = makeWrite(this, false);
    this.route = makeRoute(this, false);
    this.pending = new Map();
    this.waiting = createWaiting(this);
    this.sessions = new Map();
    this.sessionBusy = false;
    this.deliverers = new Map();
    this.isShell = (address) =>
      isShellTerminal(
        panes(),
        this.game.files(),
        address,
        heldBy(this.sticky, this.game.claude?.())
      );
    const nameOf = (address) => guestAt(this, address, "engineChat")?.name ?? null;
    this.shellRoute = createShellRoute({ hc, available: true, isShell: this.isShell, nameOf });
    this.counter = 0;
    this.askHub = createAskHub();
    this.held = NO_HELD;
    this.heldQuiet = new Map();
    this.screens = new Map();
    this.humanAt = new Map();
    this.screenStates = new Map();
    this.suggestions = createSuggestions();
    this.screenLimits = new Map();
    this.watched = null;
    this.dialogTitles = new Map();
    this.screenWatch = createScreenWatch({
      cx,
      read: (address) => this.route.read(address),
      observed: (address, text) => adoptScreen(this, address, text),
    });
    this.answerer = createAnswerer({
      route: () => this.route,
      sleep: (ms) => this.cx.sleep(ms),
      quiet: (address) => sinceHuman(this, address),
      tools: (address) => this.promptItems(address),
    });
    this.typedAnswerer = createTypedAnswerer({
      route: () => this.route,
      sleep: (ms) => this.cx.sleep(ms),
      quiet: (address) => sinceHuman(this, address),
      tools: (address) => this.promptItems(address),
      live: (address) => followedLive(this, address),
      harnessAt: (address) => harnessIdAt(this, address),
    });
    this.hcReady = false;
    this.hcAnswered = false;
    this.probing = false;
    this.probedFor = null;
    this.effortProbed = false;
    this.effortCommand = null;
    this.usageWatch = null;
    this.progress = null;
    this.progressModel = null;
    this.progressSeq = 0;
    this.changes = createChanges({ exec, gitStat: this.gitStat });
    this.pathGuard = createGuard({ exec });
    this.sidebar = null;
    this.peekRect = null;
    this.chat = null;
    this.bench = null;
    this.composer = null;
    this.benchBridge = {
      take: () => false,
      state: () => null,
      open: noop,
      show: noop,
      attach: noop,
    };
    this.composerLayout = { composed: false, card: null, footer: 0 };
    this.dragLayer = null;
    this.dragShown = false;
    this.dragHub = createDragHub({
      chat: () => chatTarget(this),
      drop: (drop) => dropRefs(this, drop.refs),
      changed: (state) => dragChanged(this, state),
      now: () => Date.now(),
    });
    this.handlers = makeHandlers(this);
    this.radioHandlers = makeRadioHandlers(this);
    this.lastBenchKey = { key: null, at: 0, source: "command" };
    this.benchHandlers = {
      ...makeBenchHandlers(this),
      key: (key) => benchKey(this, key, "action"),
    };
  }

  start(task) {
    return start(this, task);
  }

  close() {
    this.closed = true;
    cancelVoice(this);
    this.progress?.stop();
    stopScreenWatch(this);
    this.zoomToast.close();
    this.island.close();
    mascotClock.disconnect();
    if (this.bench !== null) this.bench.set_props({ ...this.sent.bench, closing: true });
    this.link?.close();
    this.radioWire?.close().catch(noop);
    stampAlive(this);
    this.timers.close();
    for (const child of [this.sidebar, this.composer, this.chat]) child?.timers?.close();
  }

  reduced() {
    return isReduced(this);
  }

  setReduced(reduced) {
    return setReduced(this, reduced);
  }

  view(size) {
    return view(this, size);
  }

  sight(size, covered) {
    return sight(this, size, covered);
  }

  roam(size, covered) {
    return roam(this, size, covered);
  }

  drawerPolicy() {
    return drawerPolicy(this);
  }

  holdSwap(ms) {
    return holdSwap(this, ms);
  }

  sceneFonts() {
    return sceneFonts(this);
  }

  sceneFrames() {
    return sceneFrames(this);
  }

  wantsBlur() {
    return wantsBlur(this);
  }

  noteWorld(scene, owner) {
    return noteWorld(this, scene, owner);
  }

  dockSpan() {
    return dockSpan(this);
  }

  noteBackdrop(backdrop) {
    return noteBackdrop(this, backdrop);
  }

  queueGlass() {
    return queueGlass(this);
  }

  queueDock() {
    return queueDock(this);
  }

  syncGlass() {
    return syncGlass(this);
  }

  glassInner() {
    return glassInner(this);
  }

  covers(point) {
    return covers(this, point);
  }

  mapCovered() {
    return mapCoveredBy(this);
  }

  pressOwner(point) {
    return pressOwner(this, point);
  }

  chatLeads() {
    return chatLeads(this);
  }

  leadIds() {
    return leadIds(this);
  }

  active() {
    return active(this);
  }

  menuShown() {
    return menuShown(this);
  }

  openSpacePicker() {
    return openSpacePicker(this);
  }

  openPathField() {
    return openPathField(this);
  }

  openFrameKinds(index) {
    return openFrameKinds(this, index);
  }

  sidebarProps(rects) {
    return sidebarProps(this, rects);
  }

  chatProps(rects) {
    return chatProps(this, rects);
  }

  promptItems(address) {
    return promptItems(this, address);
  }

  expectedTab() {
    return expectedTab(this);
  }

  tabSwitched() {
    return tabSwitched(this);
  }

  tabChanged() {
    return tabChanged(this);
  }

  syncChildren() {
    return syncChildren(this);
  }

  refreshDock() {
    return refreshDock(this);
  }

  onSize(_size, _cx) {
    return onSize(this);
  }

  syncCard() {
    return syncCard(this);
  }

  syncUsage() {
    return syncUsage(this);
  }

  screenReason(address) {
    return screenReason(this, address);
  }

  composerReason(address) {
    return composerReason(this, address);
  }

  command(name, cx) {
    return command(this, name, cx);
  }

  showPage(page) {
    return showPage(this, page);
  }

  syncRadio(hovering) {
    return syncRadio(this, hovering);
  }

  progressHelpers(view) {
    return progressHelpers(this, view);
  }

  leaveTerminal() {
    return leaveTerminal(this);
  }

  sendInbox(action, text) {
    return sendInbox(this, action, text);
  }

  showHistory() {
    return showHistory(this);
  }

  closeMenu() {
    return closeMenu(this);
  }

  toggleLook(kind, choice) {
    return toggleLook(this, kind, choice);
  }

  openSession(args) {
    return openSession(this, args);
  }

  showTerminal(tab, options1) {
    return showTerminal(this, tab, options1);
  }

  showTabChat(tab) {
    return showTabChat(this, tab);
  }

  isTerminalAuto(tab) {
    return isTerminalAuto(this, tab);
  }

  openLead(key, _cx) {
    return openLead(this, key);
  }

  openHelper(key, _cx) {
    return openHelper(this, key);
  }

  agentMenu(key) {
    return agentMenu(this, key);
  }

  dragMove(event) {
    return dragMove(this, event);
  }

  dragRelease(event) {
    return dragRelease(this, event);
  }

  dragCancel() {
    return dragCancel(this);
  }

  icon(name, size) {
    return icon(this, name, size);
  }

  noteZoom(text) {
    return noteZoom(this, text);
  }

  layers(t) {
    return layers(this, t);
  }
}
