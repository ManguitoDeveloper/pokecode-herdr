/** @import PokeCodeView from "../view.js" */
import { WebSocket } from "websocket";
import { agents, appHome, nextCommand, props, run, theme } from "herdr";
import { counts } from "../../../features/field/controllers/herd.js";
import { MENUS, Picker } from "../../../features/field/components/picker.js";
import { MOD_DIR } from "../../../shared/assets/assets.js";
import { STATS_FILE, gauge, startStats } from "../../../shared/lib/io/stats.js";
import { PokeCode } from "../../pokecode/pokecode.js";
import { SWEEP_MS } from "../view.constants.js";
import { watchPlan } from "../utils/sync.js";
import { hiddenSpecies } from "../../../shared/lib/roster/teams.js";
import { namedHarnesses, proofFiles, storedRecords } from "../utils/harness-sessions.js";
import { goHome, jump, resetZoom, viewChanged, zoomBy } from "./camera.js";
import {
  applyTeam,
  redrawTeam,
  dismissCard,
  hover,
  openCreatureMenu,
  openLead,
  portraitsOf,
  tap,
} from "./creatures.js";
import { refreshAgentTypes } from "./agent-types.js";
import { onRelease, press, release } from "./grab.js";
import { helpers } from "./live.js";
import { loadAssets, reload, watch } from "./load.js";
import { watchClaude, scanClaude } from "./claude-scan.js";
import { sweepHarnesses } from "./harness-scan.js";
import { toggleMotionDebug } from "./motion-debug.js";
import { startPoll } from "./poll.js";
import {
  campMenu,
  chooseCamp,
  chooseMap,
  chooseTrainer,
  defaultCamp,
  defaultMap,
  defaultTrainer,
  mapMenu,
  trainerChoices,
} from "./world-choice.js";

const UNWATCHED_SWEEP_MS = 15_000;

/** @param {PokeCodeView} view */
export function createHandlers(view) {
  return {
    tap: (id, cx) => tap(view, id, cx),
    press: (ref, event) => press(view, ref, event),
    claim: () => release(view, false),
    finish: (cx) => onRelease(view, cx),
    dismiss: (cx) => dismissCard(view, cx),
    follow: (id, cx) => {
      view.homed = false;
      view.focus = null;
      view.camera = { ...view.camera, follow: id };
      jump(view, cx);
    },
    unfollow: (cx) => {
      view.camera = { ...view.camera, follow: null };
      cx.notify();
    },
    dragged: () => view.dragMoved,
    over: (id, hovered, cx) => hover(view, id, hovered, cx),
    lead: (key, cx) => openLead(view, key, cx),
    menu: (target, at, cx) => openCreatureMenu(view, target, at, cx),
    peek: (terminal) => run("terminal.peek", { terminal }),
  };
}

/** @param {PokeCodeView} view */
export function createPicker(view, cx) {
  return new Picker({
    kinds: view.kinds,
    manifest: null,
    team: view.team,
    squadOf: (harness) => ({ kinds: view.kindsByHarness[harness], team: view.teams[harness] }),
    hiddenOf: (harness) => hiddenSpecies(harness, view.config, view.teams, view.kindsByHarness),
    onPick: (kind, id, harness) => {
      view.teams[harness].species[kind] = id;
      applyTeam(view, cx, harness);
    },
    onRandom: (random, harness) => {
      view.teams[harness].random = random;
      applyTeam(view, cx, harness);
    },
    onReset: () => {
      view.team.species = {};
      applyTeam(view, cx);
    },
    onDraw: (harness) => redrawTeam(view, cx, harness),
    mapMenu: () => mapMenu(view),
    onMap: (key, cx) => chooseMap(view, key, cx),
    onMapDefault: () => defaultMap(view),
    trainerMenu: () => trainerChoices(view),
    onTrainer: (key, cx) => chooseTrainer(view, key, cx),
    onTrainerDefault: () => defaultTrainer(view),
    campMenu: () => campMenu(view),
    onCamp: (key, cx) => chooseCamp(view, key, cx),
    onCampDefault: () => defaultCamp(view),
    onHover: (id, hovered, cx) => hover(view, `picker:${id}`, hovered, cx),
  });
}

/** @param {PokeCodeView} view */
export function startChrome(view, cx) {
  return new PokeCode({
    cx,
    clock: view.clock,
    WebSocket,
    size: () => view.size,
    changed: (cx) => viewChanged(view, cx),
    game: {
      menus: MENUS,
      picker: view.picker,
      icons: () => view.icons,
      iconSizes: () => view.iconSizes,
      helpersWorking: () => counts(view.herd).working,
      zoom: (direction, cx) => zoomBy(view, direction, cx),
      home: (cx) => goHome(view, cx),
      reset: (cx) => resetZoom(view, cx),
      motionDebug: (cx) => toggleMotionDebug(view, cx),
      helpers: () => helpers(view),
      kinds: () => view.cast,
      files: () => view.leadFiles,
      harnesses: () => namedHarnesses(view.harnessFiles),
      records: () => storedRecords(view),
      claude: () => ({
        scanned: view.claudeScanned,
        files: proofFiles(view.claudeFiles, view.harnessFiles),
      }),
      project: (cwd) => view.projects.label(cwd),
      listed: () => agents(),
      portraits: (agent) => portraitsOf(view, agent),
      theme: () => theme(),
      reduced: () => view.motion.reduced(),
    },
  });
}

/** @param {PokeCodeView} view */
export function boot(view, cx) {
  if (props()?.chrome === true) view.pc = startChrome(view, cx);
  if (view.pc !== null) {
    cx.spawn(async (cx) => {
      for (;;) {
        const name = await nextCommand();
        view.pc.command(name, cx);
        cx.notify();
      }
    });
  }
  cx.spawn(async (cx) => {
    const started = view.clock.now();
    await loadAssets(view);
    if (view.pc !== null) await view.pc.start(cx);
    gauge("init.ms", view.clock.now() - started);
    startStats(view.timers, `${appHome()}/${MOD_DIR}/${STATS_FILE}`);
    cx.notify();
  });
  startPoll(view);
  watch(view, cx);
  reload(view, cx);
  watchClaude(view, cx);
  scanClaude(view, cx, true);
  refreshAgentTypes(view, cx);
  const sweep = (cx) => {
    const plan = watchPlan({ watching: view.watching, onFloor: view.onFloor });
    if (plan.arm) watch(view, cx);
    if (plan.reload) reload(view, cx);
    watchClaude(view, cx);
    scanClaude(view, cx, true);
    sweepHarnesses(view, cx);
    refreshAgentTypes(view, cx);
  };
  view.timers.every(
    {
      name: "map.sweep",
      ms: SWEEP_MS,
      hidden: "pause",
      quickMs: UNWATCHED_SWEEP_MS,
      quick: () => !view.claudeWatching,
      refresh: sweep,
    },
    sweep
  );
}
