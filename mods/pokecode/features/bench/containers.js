// Adapted from the containers mod of Herdr (Apache-2.0). Changed for PokeCode, see NOTICE.md.
import { View, div } from "gpui-kit";
import { ScrollHandle, h_flex, v_flex } from "gpui-base";
import { appHome, checking, home, readTextFile, run } from "herdr";
import { exec } from "../../shared/lib/io/commands.js";
import { pulsing } from "../../shared/ui/pulse.js";
import { containerRef } from "./refs.js";
import { BENCH_CACHE, tabKey } from "./benchmodel.js";
import { cursor, headerBand, pocketChips, pressed, typed } from "./chrome.js";
import { boxWidth, confirmBox, initialConfirm, reduceConfirm } from "./confirm.js";
import { isMenuKey } from "./contextmenu.js";
import { followLifecycle, windowActive } from "./lifecycle.js";
import { LOADING_PULSE } from "./theme.js";

export const HINTS = [
  { keys: "⏎", label: "Logs" },
  { keys: "S", label: "Shell" },
  { keys: "U", label: "Start" },
  { keys: "R", label: "Restart" },
  { keys: "X", label: "Stop" },
];

export const POCKETS = [
  { id: "all", label: "All" },
  { id: "running", label: "Running" },
  { id: "stopped", label: "Stopped" },
];

export const PS_ARGV = ["ps", "-a", "--no-trunc", "--format", "{{json .}}"];

const POLL_MS = 3000;
const NOTICE_MS = 3500;
const LIST_TIMEOUT_MS = 10000;
const ACTION_TIMEOUT_MS = 90000;
const LOGS_TIMEOUT_MS = 30000;
const LOG_LINES = "500";
const MISSING_CODES = [126, 127];
const ROW_HEIGHT = 52;
const BAR_WIDTH = 72;
const BAR_HEIGHT = 8;
const DEFAULT_POKECODE_DIR = "mods/pokecode";
const LOG_DIR = `${BENCH_CACHE}/containers`;
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const HEALTH = /\s*\((healthy|unhealthy|health: starting)\)/;
const EXIT_CODE = /^Exited \((\d+)\)/;
const RUNNING_STATES = ["running", "restarting", "paused"];
const DAEMON_DOWN = [
  "cannot connect to the docker daemon",
  "failed to connect to the docker api",
  "is the docker daemon running",
  "docker.sock",
];
const SHELL_SCRIPT = "command -v bash >/dev/null && exec bash || exec sh";
const LOGS_SCRIPT = 'umask 077; dir=$1; out=$2; shift 2; mkdir -p "$dir" && "$@" > "$out" 2>&1';
const VERB_NEEDS_RUNNING = { start: false, restart: true, stop: true };
const CONFIRMED_VERBS = ["stop", "restart"];
const PRESENT = { start: "Starting…", stop: "Stopping…", restart: "Restarting…" };
const VERB_LABELS = { start: "Start", stop: "Stop", restart: "Restart" };
const CONFIRM_NOTES = {
  stop: "Anything using it loses its connection.",
  restart: "Anything using it drops its connection while it restarts.",
};
const UNIT = { second: "s", minute: "m", hour: "h", day: "d", week: "w", month: "mo", year: "y" };
const TONES = {
  running: { color: "mint", fill: 1 },
  caution: { color: "amber", fill: 0.5 },
  failed: { color: "red", fill: 0.2 },
  stopped: { color: "t3", fill: 0 },
};
const KEY_COMMANDS = {
  up: "prev",
  down: "next",
  home: "first",
  end: "last",
  enter: "open",
  s: "shell",
  u: "start",
  r: "restart",
  x: "stop",
  "[": "pocketPrev",
  "]": "pocketNext",
};
const POCKET_STEPS = { pocketPrev: -1, pocketNext: 1 };
const MOVES = { prev: -1, next: 1 };

function firstLine(text) {
  return String(text ?? "")
    .trim()
    .split("\n")[0]
    .slice(0, 160);
}

function shortImage(image) {
  if (/^(sha256:)?[0-9a-f]{12,64}$/.test(image)) return image.replace("sha256:", "").slice(0, 12);
  return image.split("@")[0].split("/").pop();
}

export function shortPorts(text) {
  const seen = new Set();
  for (const found of String(text ?? "").matchAll(/(\d+)(?:-\d+)?->(\d+)(?:-\d+)?\/\w+/g)) {
    seen.add(found[1] === found[2] ? found[1] : `${found[1]}→${found[2]}`);
  }
  const all = [...seen];
  if (all.length <= 2) return all.join("  ");
  return `${all.slice(0, 2).join("  ")}  +${all.length - 2}`;
}

export function compact(text) {
  return text
    .replace(/Less than a second/i, "<1s")
    .replace(/About an hour/i, "~1h")
    .replace(/About a minute/i, "~1m")
    .replace(
      /(\d+) (second|minute|hour|day|week|month|year)s?/g,
      (_match, count, unit) => `${count}${UNIT[unit]}`
    )
    .replace(/\s+ago$/, " ago");
}

export function toneOf({ state, health, exitCode }) {
  if (state === "running" && (health === "" || health === "healthy")) return "running";
  if (state === "dead") return "failed";
  if (state === "exited" && exitCode !== null && exitCode !== 0) return "failed";
  if (RUNNING_STATES.includes(state)) return "caution";
  return "stopped";
}

export function describeContainer(raw) {
  const state = String(raw.State ?? "").toLowerCase();
  const status = String(raw.Status ?? "");
  const health = (HEALTH.exec(status)?.[1] ?? "").replace("health: ", "");
  const exited = EXIT_CODE.exec(status);
  const exitCode = exited === null ? null : Number(exited[1]);
  const name = String(raw.Names ?? "").split(",")[0];
  const text = compact(
    status
      .replace(HEALTH, "")
      .replace(/\s*\(Paused\)/, "")
      .trim()
  );
  const flags = [
    state === "paused" ? "paused" : null,
    health === "unhealthy" || health === "starting" ? health : null,
  ];
  return {
    name,
    image: shortImage(String(raw.Image ?? "")),
    ports: shortPorts(raw.Ports),
    state,
    running: RUNNING_STATES.includes(state),
    tone: toneOf({ state, health, exitCode }),
    detail: [text, ...flags].filter(Boolean).join(" · "),
    actionable: NAME.test(name),
  };
}

export function sortContainers(list) {
  return [...list].sort(
    (a, b) => Number(b.running) - Number(a.running) || a.name.localeCompare(b.name)
  );
}

export function parsePs(stdout) {
  const found = [];
  for (const line of String(stdout ?? "").split("\n")) {
    if (line.trim() === "") continue;
    let raw = null;
    try {
      raw = JSON.parse(line);
    } catch {
      continue;
    }
    if (!raw || typeof raw !== "object" || typeof raw.Names !== "string" || raw.Names === "")
      continue;
    found.push(describeContainer(raw));
  }
  return sortContainers(found);
}

export function classifyFailure(result) {
  const text = `${result.stderr} ${result.stdout}`.toLowerCase();
  if (DAEMON_DOWN.some((fragment) => text.includes(fragment))) return { kind: "down" };
  return { kind: "other", detail: firstLine(result.stderr || result.stdout) };
}

export function classifyThrown(error) {
  const text = String(error);
  if (text.includes("not found") || text.includes("cannot start")) return { kind: "missing" };
  return { kind: "other", detail: firstLine(text) };
}

export function outcomeOf(result) {
  if (result.code === 0) return { containers: parsePs(result.stdout), error: null };
  return { containers: [], error: classifyFailure(result) };
}

export function actionArgv(verb, name) {
  if (!Object.hasOwn(VERB_NEEDS_RUNNING, verb) || !NAME.test(name)) return null;
  return [verb, name];
}

export function logLocation(root, name) {
  if (!NAME.test(name)) return null;
  const dir = `${root}/${LOG_DIR}`;
  return { dir, path: `${dir}/${name}.log` };
}

export function logsArgv(bin, location, name) {
  if (location === null || !NAME.test(name)) return null;
  return [
    "-c",
    LOGS_SCRIPT,
    "containers",
    location.dir,
    location.path,
    bin,
    "logs",
    "--tail",
    LOG_LINES,
    name,
  ];
}

export function shellRequest(bin, name) {
  if (!NAME.test(name)) return null;
  return { name: `sh ${name}`, argv: [bin, "exec", "-it", name, "sh", "-c", SHELL_SCRIPT] };
}

export function needsConfirm(verb) {
  return CONFIRMED_VERBS.includes(verb);
}

export function confirmSpecFor(verb, item) {
  const lines = [item.image, item.detail].filter(Boolean);
  const choices = [
    { id: "cancel", label: "Cancel" },
    { id: verb, label: VERB_LABELS[verb] },
  ];
  return {
    title: `${VERB_LABELS[verb]} ${item.name}?`,
    lines,
    warning: CONFIRM_NOTES[verb],
    choices,
  };
}

export function inPocket(item, pocket) {
  if (pocket === "running") return item.running;
  if (pocket === "stopped") return !item.running;
  return true;
}

export function pocketCounts(list) {
  const counts = {};
  for (const pocket of POCKETS)
    counts[pocket.id] = list.filter((item) => inPocket(item, pocket.id)).length;
  return counts;
}

export function commandFor(event) {
  const held = event?.modifiers;
  if (!held || held.control || held.alt || held.platform || held.function) return null;
  if (!Object.hasOwn(KEY_COMMANDS, event.key)) return null;
  return KEY_COMMANDS[event.key];
}

export function stepSelection(list, name, command) {
  if (list.length === 0) return null;
  if (command === "first") return list[0].name;
  if (command === "last") return list[list.length - 1].name;
  const index = list.findIndex((item) => item.name === name);
  if (index < 0) return list[0].name;
  return list[Math.min(list.length - 1, Math.max(0, index + MOVES[command]))].name;
}

export function stepPocket(current, delta) {
  const index = POCKETS.findIndex((pocket) => pocket.id === current);
  return POCKETS[(index + delta + POCKETS.length) % POCKETS.length].id;
}

function logsFailure(name, text) {
  return `Could not read logs for ${name}: ${firstLine(text)}`;
}

function statusBar(tokens, tone) {
  const fill = Math.round(BAR_WIDTH * tone.fill);
  return div()
    .w(BAR_WIDTH)
    .h(BAR_HEIGHT)
    .flex_none()
    .rounded(4)
    .overflow_hidden()
    .bg(tokens.raise2)
    .when(fill > 0, (el) => el.child(div().w(fill).h(BAR_HEIGHT).bg(tokens[tone.color])));
}

function button(tokens, fonts, spec) {
  const face = typed(div(), fonts.pixel, 12, tokens.t2)
    .id(`containers-${spec.id}`)
    .h(24)
    .px(8)
    .flex_none()
    .flex()
    .items_center()
    .rounded(6)
    .border(1)
    .border_color(tokens.hairline)
    .cursor_pointer()
    .on_mouse_down(
      "left",
      pressed((_event, cx) => spec.run(cx))
    )
    .child(spec.label);
  if (spec.tone === undefined) return face.hover((s) => s.bg(tokens.hover));
  return face.bg(tokens[spec.tone]).border_color(tokens[spec.tone]).text_color(tokens.onAccent);
}

function message(tokens, fonts, spec) {
  return v_flex()
    .flex_1()
    .items_center()
    .justify_center()
    .gap(8)
    .px(24)
    .child(typed(div(), fonts.pixel, 12, tokens.t1).child(spec.title))
    .child(typed(div(), fonts.body, 12.5, tokens.t3).child(spec.body))
    .when(spec.action !== undefined, (el) => el.child(button(tokens, fonts, spec.action)));
}

export default class Containers extends View {
  get look() {
    return this.host.look;
  }

  init(props, cx) {
    this.cx = cx;
    this.host = props.host;
    this.focused = false;
    this.containers = [];
    this.error = null;
    this.loaded = false;
    this.loading = false;
    this.again = false;
    this.visible = true;
    this.stopped = false;
    this.ticker = null;
    this.wasActive = windowActive();
    this.pocket = POCKETS[0].id;
    this.selected = null;
    this.confirming = null;
    this.size = null;
    this.busy = new Map();
    this.fetched = new Set();
    this.bin = null;
    this.notice = null;
    this.noticeId = 0;
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.focused = props.focused === true;
    if (this.focused) cx.spawn(async () => this.handle.focus());
    if (checking()) return;
    cx.spawn((task) => this.load(task));
    this.schedule(cx);
  }

  update(props) {
    if (props.focused && !this.focused) this.handle.focus();
    this.focused = props.focused === true;
    followLifecycle(this, props, this.cx);
  }

  async close(_cx) {
    this.stopped = true;
    this.ticker?.cancel();
  }

  setVisible(visible) {
    this.visible = visible;
  }

  schedule(cx) {
    this.ticker = cx.timer.after(POLL_MS, (task) => {
      this.tick(task);
      if (!this.stopped) this.schedule(task);
    });
  }

  tick(cx) {
    const active = windowActive();
    const regained = active && !this.wasActive;
    this.wasActive = active;
    if (!this.visible || !active) return;
    if (regained || !this.loading) cx.spawn((task) => this.load(task));
  }

  candidates() {
    const known = this.bin === null ? [] : [this.bin];
    return [
      ...known,
      "/usr/local/bin/docker",
      `${home()}/.orbstack/bin/docker`,
      "/opt/homebrew/bin/docker",
    ];
  }

  async probe(attempt) {
    let last = new Error("docker not found");
    for (const bin of this.candidates()) {
      try {
        const result = await attempt(bin);
        if (!MISSING_CODES.includes(result.code)) {
          this.bin = bin;
          return result;
        }
      } catch (error) {
        last = error;
      }
    }
    throw last;
  }

  async load(cx) {
    if (this.loading) {
      this.again = true;
      return;
    }
    this.loading = true;
    do {
      this.again = false;
      const outcome = await this.read();
      this.containers = outcome.containers;
      this.error = outcome.error;
      this.loaded = true;
      this.settle();
      cx.notify();
    } while (this.again);
    this.loading = false;
  }

  async read() {
    try {
      return outcomeOf(await this.probe((bin) => exec(bin, PS_ARGV, { timeout: LIST_TIMEOUT_MS })));
    } catch (error) {
      return { containers: [], error: classifyThrown(error) };
    }
  }

  visibleList() {
    return this.containers.filter((item) => inPocket(item, this.pocket));
  }

  current() {
    return this.containers.find((item) => item.name === this.selected) ?? null;
  }

  settle() {
    const list = this.visibleList();
    if (!list.some((item) => item.name === this.selected)) this.selected = list[0]?.name ?? null;
    const item = this.current();
    if (this.confirming === null) return;
    if (item === null || item.name !== this.confirming.name || !item.running)
      this.confirming = null;
  }

  flash(text, cx) {
    this.noticeId += 1;
    const id = this.noticeId;
    this.notice = text;
    cx.timer.after(NOTICE_MS, (task) => {
      if (this.noticeId !== id) return;
      this.notice = null;
      task.notify();
    });
    cx.notify();
  }

  select(name, cx) {
    this.selected = name;
    this.confirming = null;
    const index = this.visibleList().findIndex((item) => item.name === name);
    if (index >= 0) this.scroll.scroll_to_item(index);
    cx.notify();
  }

  setPocket(id, cx) {
    this.pocket = id;
    this.settle();
    this.confirming = null;
    cx.notify();
  }

  async fetchLogs(name, location) {
    try {
      const reply = await this.probe((bin) =>
        exec("/bin/sh", logsArgv(bin, location, name), { timeout: LOGS_TIMEOUT_MS })
      );
      if (reply.code === 0) return null;
      const written = await readTextFile(location.path);
      return logsFailure(name, written ?? reply.stderr);
    } catch (error) {
      return logsFailure(name, error);
    }
  }

  showLogs(path) {
    const request = { kind: "code", path };
    this.host.close(tabKey(request));
    this.host.open(request);
  }

  openLogs(item, cx) {
    const location = logLocation(appHome(), item.name);
    if (location === null || this.busy.has(item.name)) return;
    this.busy.set(item.name, "Reading logs…");
    cx.notify();
    cx.spawn(async (task) => {
      const failure = await this.fetchLogs(item.name, location);
      this.busy.delete(item.name);
      if (failure === null) {
        this.fetched.add(item.name);
        this.showLogs(location.path);
      }
      if (failure !== null) this.flash(failure, task);
      task.notify();
    });
  }

  openShell(item) {
    if (item === null || !item.running) return;
    const request = shellRequest(this.bin ?? "docker", item.name);
    if (request !== null) run("tab.new", request);
  }

  async perform(item, verb) {
    const failed = `Could not ${verb} ${item.name}`;
    try {
      const reply = await this.probe((bin) =>
        exec(bin, actionArgv(verb, item.name), { timeout: ACTION_TIMEOUT_MS })
      );
      if (reply.code === 0) return null;
      return `${failed}: ${firstLine(reply.stderr)}`;
    } catch (error) {
      return `${failed}: ${firstLine(error)}`;
    }
  }

  act(item, verb, cx) {
    if (actionArgv(verb, item.name) === null || this.busy.has(item.name)) return;
    this.confirming = null;
    this.busy.set(item.name, PRESENT[verb]);
    cx.notify();
    cx.spawn(async (task) => {
      const failure = await this.perform(item, verb);
      this.busy.delete(item.name);
      if (failure !== null) this.flash(failure, task);
      await this.load(task);
      task.notify();
    });
  }

  ask(item, verb, cx) {
    if (!item.actionable || this.busy.has(item.name)) return;
    if (!needsConfirm(verb)) return this.act(item, verb, cx);
    this.confirming = {
      name: item.name,
      verb,
      spec: confirmSpecFor(verb, item),
      state: initialConfirm(),
    };
    this.handle.focus();
    cx.notify();
  }

  resolveConfirm(choice, cx) {
    if (this.confirming === null) return;
    const { name, verb } = this.confirming;
    this.confirming = null;
    const item = this.current();
    if (choice === verb && item !== null && item.name === name) this.act(item, verb, cx);
    cx.notify();
  }

  confirmKey(event, cx) {
    const outcome = reduceConfirm(this.confirming.state, event.key, this.confirming.spec.choices);
    this.confirming = { ...this.confirming, state: outcome.state };
    cx.stop_propagation();
    if (outcome.result !== null) this.resolveConfirm(outcome.result, cx);
    cx.notify();
  }

  confirmHandlers() {
    return {
      onChoose: (choice, cx) => this.resolveConfirm(choice, cx),
      onHover: (index, cx) => {
        if (this.confirming === null || this.confirming.state.index === index) return;
        this.confirming = { ...this.confirming, state: { index } };
        cx.notify();
      },
    };
  }

  enter(cx) {
    const item = this.current();
    if (item !== null) this.openLogs(item, cx);
  }

  verb(name, cx) {
    const item = this.current();
    if (item === null || item.running !== VERB_NEEDS_RUNNING[name]) return;
    this.ask(item, name, cx);
  }

  openOrbStack(cx) {
    cx.spawn(async (task) => {
      try {
        await exec("open", ["-a", "OrbStack"]);
      } catch (error) {
        this.flash(`Could not open OrbStack: ${firstLine(error)}`, task);
      }
      task.notify();
    });
  }

  command(name, cx) {
    const handlers = {
      shell: () => this.openShell(this.current()),
      open: () => this.enter(cx),
    };
    if (Object.hasOwn(VERB_NEEDS_RUNNING, name)) return this.verb(name, cx);
    if (Object.hasOwn(POCKET_STEPS, name))
      return this.setPocket(stepPocket(this.pocket, POCKET_STEPS[name]), cx);
    if (Object.hasOwn(handlers, name)) return handlers[name]();
    this.select(stepSelection(this.visibleList(), this.selected, name), cx);
  }

  press(event, cx) {
    if (this.confirming !== null) return this.confirmKey(event, cx);
    if (isMenuKey(event)) {
      cx.stop_propagation();
      this.openMenu(undefined);
      return;
    }
    const name = commandFor(event);
    if (name === null) return;
    cx.stop_propagation();
    this.command(name, cx);
  }

  openMenu(event) {
    const item = this.current();
    const ref = containerRef({ name: item?.name });
    if (ref === null) return;
    this.host.refs.menu([ref], event, { restore: () => this.handle.focus() });
  }

  click(item, event, cx) {
    cx.stop_propagation();
    this.handle.focus();
    this.select(item.name, cx);
    if (event.click_count >= 2) {
      this.openLogs(item, cx);
      return;
    }
    const ref = containerRef({ name: item.name });
    if (ref !== null) this.host.refs.press([ref], event);
  }

  secondary(item, event, cx) {
    cx.stop_propagation();
    this.handle.focus();
    this.select(item.name, cx);
    this.openMenu(event);
  }

  row(tokens, fonts, item) {
    const selected = item.name === this.selected;
    const dir = this.host.config?.pokecodeDir ?? DEFAULT_POKECODE_DIR;
    const meta = [item.image, item.ports].filter(Boolean).join("  ·  ");
    const detail = this.busy.get(item.name) ?? item.detail;
    return h_flex()
      .id(`container-${item.name}`)
      .h(ROW_HEIGHT)
      .w_full()
      .flex_none()
      .items_center()
      .gap(8)
      .px(10)
      .rounded(8)
      .border(1)
      .border_color(tokens.glassChat)
      .cursor_pointer()
      .when(selected, (el) => el.bg(tokens.selected).border_color(tokens.selectedRing))
      .when(!selected, (el) => el.hover((s) => s.bg(tokens.hover)))
      .on_mouse_down("left", (event, cx) => this.click(item, event, cx))
      .on_mouse_down("right", (event, cx) => this.secondary(item, event, cx))
      .child(
        div()
          .w(11)
          .flex_none()
          .when(selected, (el) => el.child(cursor(tokens, dir, !this.look.reduceMotion())))
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(
            typed(div(), fonts.body, 13, tokens.t1)
              .font_weight(500)
              .whitespace_nowrap()
              .truncate()
              .child(item.name)
          )
          .child(
            typed(div(), fonts.mono, 11.5, tokens.t3).whitespace_nowrap().truncate().child(meta)
          )
      )
      .child(
        v_flex()
          .w(BAR_WIDTH)
          .flex_none()
          .gap(4)
          .child(statusBar(tokens, TONES[item.tone]))
          .child(
            typed(div(), fonts.mono, 11, tokens.t3).whitespace_nowrap().truncate().child(detail)
          )
      );
  }

  list(tokens, fonts, items) {
    return v_flex()
      .id("containers-list")
      .flex_1()
      .min_h(0)
      .px(6)
      .gap(2)
      .overflow_y_scroll()
      .track_scroll(this.scroll)
      .children(items.map((item) => this.row(tokens, fonts, item)));
  }

  actions(item) {
    if (!item.actionable) return [];
    const logs = { id: "logs", label: "Logs", run: (cx) => this.openLogs(item, cx) };
    if (this.fetched.has(item.name)) logs.label = "Refresh logs";
    if (!item.running)
      return [logs, { id: "start", label: "Start", run: (cx) => this.ask(item, "start", cx) }];
    return [
      logs,
      { id: "shell", label: "Shell", run: () => this.openShell(item) },
      { id: "restart", label: "Restart", run: (cx) => this.ask(item, "restart", cx) },
      { id: "stop", label: "Stop", run: (cx) => this.ask(item, "stop", cx) },
    ];
  }

  confirmLayer(tokens, fonts) {
    const dir = this.host.config?.pokecodeDir ?? DEFAULT_POKECODE_DIR;
    return confirmBox(
      tokens,
      fonts,
      this.confirming.spec,
      this.confirming.state,
      this.confirmHandlers(),
      dir,
      boxWidth(this.size?.width)
    );
  }

  strip(tokens, fonts) {
    const item = this.current();
    const strip = h_flex()
      .id("containers-strip")
      .w_full()
      .flex_none()
      .flex_wrap()
      .px(12)
      .py(6)
      .gap(8)
      .items_center()
      .border_t(1)
      .border_color(tokens.hairline);
    if (item === null) return strip;
    return strip
      .child(
        typed(div(), fonts.mono, 11.5, tokens.t3)
          .flex_1()
          .min_w(80)
          .truncate()
          .child(this.notice ?? item.name)
      )
      .children(this.actions(item).map((spec) => button(tokens, fonts, spec)));
  }

  controls(tokens, fonts) {
    const counts = pocketCounts(this.containers);
    const pockets = POCKETS.map((pocket) => ({
      id: pocket.id,
      label: pocket.label,
      count: counts[pocket.id],
      onPress: (id, cx) => this.setPocket(id, cx),
    }));
    return h_flex()
      .id("containers-controls")
      .w_full()
      .flex_none()
      .px(12)
      .py(8)
      .child(pocketChips(tokens, pockets, this.pocket, fonts));
  }

  failure(tokens, fonts) {
    if (this.error.kind === "down") {
      const action = { id: "orbstack", label: "Open OrbStack", run: (cx) => this.openOrbStack(cx) };
      return message(tokens, fonts, {
        title: "DOCKER IS OFF",
        body: "Start OrbStack to see and manage your containers.",
        action,
      });
    }
    if (this.error.kind === "missing") {
      return message(tokens, fonts, {
        title: "NO DOCKER",
        body: "Install OrbStack or Docker Desktop to manage containers here.",
      });
    }
    return message(tokens, fonts, {
      title: "CAN'T READ CONTAINERS",
      body: this.error.detail || "Docker returned an error.",
    });
  }

  loadingCard(tokens, fonts) {
    return v_flex()
      .flex_1()
      .items_center()
      .justify_center()
      .child(
        typed(div(), fonts.pixel, 12, tokens.t1)
          .when(!this.look.reduceMotion(), (el) => pulsing(el, LOADING_PULSE))
          .child("READING CONTAINERS")
      );
  }

  renderContent(tokens, fonts) {
    if (this.error !== null) return this.failure(tokens, fonts);
    if (!this.loaded) return this.loadingCard(tokens, fonts);
    if (this.containers.length === 0) {
      return message(tokens, fonts, {
        title: "NO CONTAINERS",
        body: "Containers you create show up here.",
      });
    }
    const items = this.visibleList();
    if (items.length === 0) {
      return message(tokens, fonts, {
        title: "NOTHING HERE",
        body: "No container is in this pocket.",
      });
    }
    return this.list(tokens, fonts, items);
  }

  render() {
    const tokens = this.look.tokens();
    const fonts = this.look.fonts();
    return v_flex()
      .id("containers")
      .size_full()
      .min_h(0)
      .relative()
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.press(event, cx))
      .on_size_change((size, cx) => {
        this.size = size;
        cx.notify();
      })
      .on_mouse_down("left", () => this.handle.focus())
      .child(headerBand(tokens, "Containers", [{ keys: "[ ]" }], [], fonts))
      .child(this.controls(tokens, fonts))
      .child(this.renderContent(tokens, fonts))
      .when(this.error === null && this.loaded, (el) => el.child(this.strip(tokens, fonts)))
      .when(this.confirming !== null, (el) => el.child(this.confirmLayer(tokens, fonts)));
  }
}
