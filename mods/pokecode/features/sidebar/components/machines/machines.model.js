export const LOCAL_LABEL = "This computer";
export const RECONNECTING_KEY = "machines.reconnecting";
export const FOLDED_KEY = "machines.folded";
export const KINDS = Object.freeze(["connected", "loading", "login", "rebuilt", "offline"]);

const REBUILT_WHY = /^a different core answers there \("[^"]+"\)$/;
const SAFE_ARG = /^[a-z0-9_@%+=:,./-]+$/i;
const DEFAULT_RAW_STATE = "asleep";

const TONE_BY_KIND = Object.freeze({
  connected: "mint",
  loading: "amber",
  login: "red",
  rebuilt: "amber",
  offline: "t3",
});

export function shellArg(value) {
  if (SAFE_ARG.test(value)) return value;
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function loginCommand(name) {
  return `hc machine login ${shellArg(name)}`;
}

export function stateLabel(raw) {
  return (raw ?? DEFAULT_RAW_STATE).replace(/_/g, " ");
}

export function isRebuilt(machine) {
  return machine?.state === "unreachable" && REBUILT_WHY.test(machine.why ?? "");
}

function parseJson(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function parseMachines(stdout) {
  const parsed = parseJson(stdout, null);
  if (!Array.isArray(parsed?.machines)) return [];
  return parsed.machines.filter(
    (machine) => typeof machine?.name === "string" && !machine.temporary
  );
}

export function parseReconnecting(text) {
  const parsed = parseJson(text ?? "{}", null);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  return Object.fromEntries(
    Object.entries(parsed).map(([name, state]) => [name, { ...state, busy: false }])
  );
}

export function parseFolded(text) {
  const parsed = parseJson(text ?? "[]", []);
  if (!Array.isArray(parsed)) return new Set();
  return new Set(parsed);
}

export function serializeFolded(folded) {
  return JSON.stringify([...folded]);
}

export function toggleFolded(folded, name) {
  const next = new Set(folded);
  if (next.has(name)) {
    next.delete(name);
  } else {
    next.add(name);
  }
  return next;
}

export function reconnectArgs(machine) {
  const args = ["machine", "add"];
  if (machine.via) {
    args.push("--via", machine.target);
  } else {
    args.push(machine.target);
  }
  args.push("--name", machine.name);
  if (machine.session) args.push("--session", machine.session);
  if (machine.temporary) args.push("--temp");
  return args;
}

export function failureMessage(result) {
  const parsed = parseJson(result.stdout || result.stderr, null);
  return parsed?.error?.message || result.stderr || result.stdout || "Couldn't connect.";
}

async function ask(hc, args) {
  const result = await hc([...args, "--json"]);
  if (result.code !== 0) throw new Error(failureMessage(result));
}

export async function reconnectMachine(machine, previous, hc, save) {
  let state = { machine, removed: previous?.removed === true, busy: true, error: null };
  save(state);
  try {
    if (!state.removed) {
      await ask(hc, ["machine", "rm", machine.name]);
      state = { ...state, removed: true };
      save(state);
    }
    await ask(hc, reconnectArgs(machine));
    return null;
  } catch (error) {
    return { ...state, busy: false, error: String(error.message ?? error) };
  }
}

function includes(collection, value) {
  if (!collection) return false;
  if (collection instanceof Set) return collection.has(value);
  return collection.includes(value);
}

const machineOf = (space) => space.machine ?? null;

function remoteNames(machines, spaces, reconnecting) {
  const names = new Set([
    ...spaces.map(machineOf),
    ...machines.map((machine) => machine.name),
    ...Object.keys(reconnecting),
  ]);
  names.delete(null);
  return [...names].sort();
}

function isLoading(name, machine, context, spaces) {
  const layout = context.layouts.find((entry) => entry.name === name)?.layout;
  if (layout === "loading") return true;
  if (layout === undefined && machine?.state === "connected") return true;
  return spaces.some((space) => machineOf(space) === name && !includes(context.shown, space.id));
}

function kindOf(name, machine, repair, loading) {
  if (name === null) return loading ? "loading" : "connected";
  if (isRebuilt(machine) || repair) return "rebuilt";
  if (machine?.state === "needs_login") return "login";
  if (machine?.state !== "connected") return "offline";
  if (loading) return "loading";
  return "connected";
}

function bodyOf(kind, folded, shown, loading) {
  if (folded || kind === "rebuilt") return "none";
  if (shown > 0) return "spaces";
  if (loading) return "loading";
  if (kind === "offline" || kind === "login") return "none";
  return "empty";
}

function tooltipOf(name, kind, machine, login) {
  if (name === null) return LOCAL_LABEL;
  if (kind === "login") return `${name} needs a login: run ${login}. Click for Copy.`;
  return `${name} · ${stateLabel(machine?.state)}`;
}

function cardOf(kind, collapsed) {
  if (collapsed || kind === "connected" || kind === "loading") return null;
  return kind;
}

function loginOf(kind, name, copied) {
  if (kind !== "login") return null;
  const command = loginCommand(name);
  return { command, copied: copied === command };
}

function reconnectOf(kind, repair) {
  if (kind !== "rebuilt") return null;
  return { busy: repair?.busy === true, error: repair?.error ?? null };
}

function buildGroup(name, context, data) {
  const { machine, repair, spaces } = data;
  const collapsed = context.collapsed === true;
  const loading = isLoading(name, machine, context, spaces);
  const kind = kindOf(name, machine, repair, loading);
  const shown = spaces.filter(
    (space) => machineOf(space) === name && includes(context.shown, space.id)
  ).length;
  const folded = includes(context.folded, name);
  const login = loginOf(kind, name, context.copied);
  const connected = kind === "connected" || kind === "loading";
  const card = cardOf(kind, collapsed);
  return {
    key: name ?? "local",
    name,
    label: name ?? LOCAL_LABEL,
    local: name === null,
    kind,
    stateLabel: stateLabel(machine?.state),
    tone: TONE_BY_KIND[kind],
    pulse: kind === "loading",
    connected,
    canAdd: connected,
    folded,
    spaces: shown,
    body: bodyOf(kind, folded, shown, loading),
    card,
    blocks: card === null ? 1 : 2,
    tooltip: tooltipOf(name, kind, machine, login?.command),
    login,
    reconnect: reconnectOf(kind, repair),
    why: machine?.why ?? null,
    lingers: machine?.keeps_running_after_logout === false,
    machine: machine ?? null,
    collapsed,
    look: context.look ?? null,
    fonts: context.fonts ?? null,
    reduceMotion: context.reduceMotion === true,
  };
}

export function buildMachines(machines, context = {}) {
  const known = machines ?? [];
  const spaces = context.spaces ?? [];
  const reconnecting = context.reconnecting ?? {};
  const full = { ...context, layouts: context.layouts ?? [] };
  const names = [null, ...remoteNames(known, spaces, reconnecting)];
  return names.map((name) => {
    const repair = reconnecting[name] ?? null;
    const machine = known.find((entry) => entry.name === name) ?? repair?.machine ?? null;
    return buildGroup(name, full, { machine, repair, spaces });
  });
}

export function hasRemote(groups) {
  return groups.length > 1;
}
