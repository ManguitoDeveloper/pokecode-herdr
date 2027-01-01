import { View } from "gpui-kit";
import { checking, home, props, theme, window } from "herdr";
import { exec } from "../../shared/lib/io/commands.js";
import { DockPiece } from "../components/dock/dock.js";
import { stripEl } from "../components/strip/strip.js";
import { PINCH_IDLE, WHEEL_IDLE } from "../../features/field/utils/camera.js";
import { createProjects } from "../../features/field/controllers/projects.js";
import { createHold } from "../../features/field/controllers/level-hold.js";
import { createHand } from "../../features/field/controllers/hand.js";
import { createTags } from "../../features/field/controllers/tags.js";
import { createWalkers } from "../../features/field/controllers/walkers.js";
import { LIVE } from "../../features/field/utils/sync.js";
import { createBook, emptyWorld } from "../../features/field/controllers/world.js";
import { emptyKits } from "../../features/field/utils/camps.js";
import { emptyTeam } from "../../shared/lib/roster/species.js";
import { createClock } from "../../shared/lib/clock/clock.js";
import { createTimers } from "../../shared/lib/clock/timers.js";
import { timed } from "../../shared/lib/io/stats.js";
import { build, curtain } from "./components/root.js";
import { boot, createHandlers, createPicker } from "./controllers/boot.js";
import { createFieldTabs } from "./controllers/field-tab.js";
import { emptyStore } from "./controllers/load.js";
import { rostersOf } from "./controllers/creatures.js";
import { reducedChanged } from "./controllers/motion.js";
import { createReduceMotion } from "./controllers/reduce-motion.js";
import { noteShellReturns } from "./controllers/harness-scan.js";
import { noteRedraw, noteShown, noteVisible, rearm } from "./controllers/poll.js";
import { createHealth, redrawWatch, viewShot } from "./controllers/pulse.js";
import { enter, noteCue, noteSettled } from "./controllers/tick.js";
import { landMap, startWipe } from "./controllers/wipe.js";
import { liftOf } from "./utils/lift.js";
import { createRuns } from "./utils/sync.js";
import { DATA_MS, WORLD_FIELDS } from "./view.constants.js";

export default class PokeCodeView extends View {
  init(_props, cx) {
    const dock = props()?.dock;
    this.strip = props()?.strip === true;
    this.piece = typeof dock === "string" ? new DockPiece(dock, cx) : null;
    if (this.piece !== null || this.strip) return;
    this.lift = liftOf(props()?.lift);
    this.entries = [];
    this.onFloor = 0;
    this.watching = false;
    this.motionDebug = null;
    this.runs = createRuns();
    this.stateCache = new Map();
    this.seen = new Set();
    this.dir = `${home()}/.local/state/pokecode/agents`;
    this.size = null;
    this.tab = null;
    this.shown = null;
    this.cued = null;
    this.clock = createClock({
      after: (ms, run) => cx.timer.after(ms, run),
      every: (ms, run) => cx.timer.every(ms, run),
      visible: () => window()?.visible,
    });
    this.timers = createTimers(this.clock);
    this.walkers = createWalkers(this.clock.after, redrawWatch(this, "walkers"));
    this.tagViews = createTags(this.clock.after, redrawWatch(this, "tags"));
    this.hand = createHand(this.clock.after, redrawWatch(this, "hand"));
    this.hand.mount(cx);
    this.fieldTabs = createFieldTabs({ now: this.clock.now });
    this.motion = createReduceMotion({
      exec,
      onChange: (reduced) => reducedChanged(this, reduced),
    });
    this.windowActive = true;
    this.frozenAt = null;
    this.frozenWorld = null;
    this.sync = LIVE;
    this.syncShot = viewShot(this);
    this.dueAt = null;
    this.poll = null;
    this.pollAt = null;
    this.pollMs = DATA_MS;
    this.health = createHealth(this.clock);
    this.clocked = false;
    this.stack = new Map();
    this.marks = [];
    this.wasShown = true;
    this.details = new Map();
    this.projects = createProjects({ exec });
    this.config = null;
    this.manifest = null;
    this.creatures = null;
    this.owner = null;
    this.ownerStamp = null;
    this.maps = null;
    this.assets = null;
    this.pages = null;
    this.rows = [];
    this.overs = [];
    this.waters = [];
    this.stores = { map: emptyStore(), trainer: emptyStore(), camp: emptyStore() };
    this.kits = emptyKits();
    this.campRows = [];
    this.says = new Map();
    this.icons = new Set();
    this.iconSizes = {};
    this.font = null;
    this.team = emptyTeam();
    this.teamText = null;
    this.pendingDraws = [];
    this.drawSaving = null;
    this.teamPath = undefined;
    this.kinds = {};
    this.cast = {};
    this.agentTypes = new Set();
    this.rand = Math.random;
    const rosters = rostersOf(this.team, this.kinds, this.agentTypes);
    this.teams = rosters.teams;
    this.kindsByHarness = rosters.kindsByHarness;
    this.typesByHarness = rosters.typesByHarness;
    this.agentFiles = new Map();
    this.agentScanning = false;
    this.mode = "idle";
    this.drag = null;
    this.dragMoved = false;
    this.grab = null;
    this.pointer = null;
    this.pointerDue = 0;
    this.inside = false;
    this.over = new Set();
    this.dropAt = null;
    this.leftAt = null;
    this.touchedAt = 0;
    this.lastTap = null;
    this.pinching = PINCH_IDLE;
    this.wheeling = WHEEL_IDLE;
    this.glide = null;
    this.focus = null;
    this.goal = null;
    this.levels = null;
    this.hold = createHold();
    this.warmed = null;
    this.move = null;
    this.frameShot = viewShot(this);
    this.book = createBook();
    this.world = emptyWorld();
    this.wipe = null;
    this.wipeTick = null;
    this.pinned = null;
    this.files = [];
    /** @type {import("../pokecode/pokecode.js").PokeCode | null} */
    this.pc = null;
    this.host = cx;
    this.hookFiles = new Map();
    this.sayRecords = [];
    this.claudeFiles = new Map();
    this.harnessFiles = new Map();
    this.harnessProof = null;
    this.harnessCache = new Map();
    this.harnessReading = null;
    this.harnessAgain = false;
    this.harnessRecheck = false;
    this.harnessShells = new Set();
    this.terminalsDir = `${home()}/.local/state/pokecode/terminals`;
    this.ownSession = undefined;
    this.claudeScanned = false;
    this.claudeWatching = false;
    this.claudeScanning = false;
    this.claudeAgain = false;
    this.claudeRetry = null;
    this.claudeStep = 0;
    this.leadFiles = new Map();
    this.limited = null;
    this.creatureMenu = null;
    this.creatureMenuFocus = null;
    this.on = createHandlers(this);
    this.picker = createPicker(this, cx);
    if (checking()) return;
    this.creatureMenuFocus = cx.focus_handle();
    boot(this, cx);
  }

  render(cx) {
    if (this.strip) return stripEl(theme());
    noteCue(this);
    if (this.piece !== null) return this.piece.draw();
    noteRedraw(this);
    noteShown(this);
    noteVisible(this);
    noteShellReturns(this);
    this.timers?.resume();
    this.pc?.timers?.resume();
    const tree = timed("parent", () => build(this, cx));
    noteSettled(this);
    rearm(this);
    return tree;
  }

  async close() {
    this.pc?.close();
    this.assets?.stop();
    this.pages?.stop();
    this.timers?.close();
  }

  curtain(frame, covering) {
    return curtain(this, frame, covering);
  }

  enter(tab, all, now) {
    return enter(this, tab, all, now);
  }

  startWipe(cx, now) {
    return startWipe(this, cx, now);
  }

  landMap(tab, next, cx) {
    return landMap(this, tab, next, cx);
  }
}

for (const key of WORLD_FIELDS) {
  Object.defineProperty(PokeCodeView.prototype, key, {
    configurable: true,
    get() {
      return this.world[key];
    },
    set(value) {
      this.world[key] = value;
    },
  });
}
