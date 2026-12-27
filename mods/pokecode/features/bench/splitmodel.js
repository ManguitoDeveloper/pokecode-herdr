const MAX_GROUPS = 3;
const MIN_FRACTION = 0.15;
export const EDGE_ZONE = 0.25;

const DIRECTION_BY_SIDE = { right: "row", down: "column" };

function equalSizes(count) {
  return Array.from({ length: count }, () => 1 / count);
}

function nextId(groups) {
  const numbers = groups.map((group) => Number(group.id.slice(1)) || 0);
  return `g${Math.max(0, ...numbers) + 1}`;
}

function locate(state, key) {
  for (let group = 0; group < state.groups.length; group += 1) {
    const tab = state.groups[group].tabs.indexOf(key);
    if (tab >= 0) return { group, tab };
  }
  return null;
}

function validGroup(state, index) {
  return Number.isInteger(index) && index >= 0 && index < state.groups.length;
}

function replaceAt(list, index, value) {
  return list.map((entry, at) => {
    if (at === index) return value;
    return entry;
  });
}

function withoutKey(group, key) {
  const at = group.tabs.indexOf(key);
  const tabs = group.tabs.filter((tab) => tab !== key);
  if (group.active !== key) return { ...group, tabs };
  return { ...group, tabs, active: tabs[Math.min(at, tabs.length - 1)] ?? null };
}

function collapse(state, index) {
  if (state.groups.length < 2) return state;
  let neighbour = index - 1;
  let after = index - 1;
  if (index === 0) {
    neighbour = 1;
    after = 0;
  }
  const sizes = state.sizes
    .map((size, at) => {
      if (at === neighbour) return size + state.sizes[index];
      return size;
    })
    .filter((_, at) => at !== index);
  const groups = state.groups.filter((_, at) => at !== index);
  let focused = state.focused;
  if (focused === index) focused = after;
  else if (focused > index) focused -= 1;
  return { ...state, groups, sizes, focused };
}

function collapseIfEmpty(state, index) {
  if (state.groups[index].tabs.length > 0) return state;
  return collapse(state, index);
}

function focusById(state, id) {
  const at = state.groups.findIndex((group) => group.id === id);
  return { ...state, focused: Math.max(0, at) };
}

/** @public */
export function emptyState() {
  return { dir: "row", groups: [{ id: "g1", tabs: [], active: null }], sizes: [1], focused: 0 };
}

/** @public */
export function open(state, key, group) {
  const found = locate(state, key);
  if (found) {
    const target = state.groups[found.group];
    return {
      ...state,
      groups: replaceAt(state.groups, found.group, { ...target, active: key }),
      focused: found.group,
    };
  }
  let index = state.focused;
  if (validGroup(state, group)) index = group;
  const target = state.groups[index];
  const groups = replaceAt(state.groups, index, {
    ...target,
    tabs: [...target.tabs, key],
    active: key,
  });
  return { ...state, groups, focused: index };
}

/** @public */
export function splitRefusal(state, key, direction) {
  const dir = DIRECTION_BY_SIDE[direction];
  const found = locate(state, key);
  if (!dir) return "Unknown split direction";
  if (!found && state.groups[state.focused].tabs.length === 0) return null;
  if (state.groups.length >= MAX_GROUPS)
    return "Three groups is the limit: close one before splitting";
  if (state.groups.length >= 2 && state.dir !== dir)
    return "Groups tile in one direction: close one before splitting the other way";
  if (found && state.groups[found.group].tabs.length === 1)
    return "A group with one tab cannot split: open another tab first";
  return null;
}

/** @public */
export function split(state, key, direction) {
  if (splitRefusal(state, key, direction) !== null) return state;
  const found = locate(state, key);
  if (!found && state.groups[state.focused].tabs.length === 0) return open(state, key);
  const source = found ? found.group : state.focused;
  const half = state.sizes[source] / 2;
  const created = { id: nextId(state.groups), tabs: [key], active: key };
  let groups = state.groups;
  if (found) groups = replaceAt(groups, source, withoutKey(groups[source], key));
  groups = [...groups.slice(0, source + 1), created, ...groups.slice(source + 1)];
  const sizes = [
    ...replaceAt(state.sizes, source, half).slice(0, source + 1),
    half,
    ...state.sizes.slice(source + 1),
  ];
  return { dir: DIRECTION_BY_SIDE[direction], groups, sizes, focused: source + 1 };
}

/** @public */
export function move(state, key, group, index) {
  const found = locate(state, key);
  if (!found || !validGroup(state, group)) return state;
  const targetId = state.groups[group].id;
  let groups = state.groups;
  if (found.group !== group)
    groups = replaceAt(groups, found.group, withoutKey(groups[found.group], key));
  const target = groups[group];
  const tabs = target.tabs.filter((tab) => tab !== key);
  const at = Math.max(0, Math.min(Number.isInteger(index) ? index : tabs.length, tabs.length));
  tabs.splice(at, 0, key);
  groups = replaceAt(groups, group, { ...target, tabs, active: key });
  const moved = collapseIfEmpty({ ...state, groups }, found.group);
  return focusById(moved, targetId);
}

/** @public */
export function close(state, key) {
  const found = locate(state, key);
  if (!found) return state;
  const groups = replaceAt(state.groups, found.group, withoutKey(state.groups[found.group], key));
  return collapseIfEmpty({ ...state, groups }, found.group);
}

/** @public */
export function resize(state, index, fraction) {
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= state.groups.length - 1 ||
    !Number.isFinite(fraction)
  )
    return state;
  const pair = state.sizes[index] + state.sizes[index + 1];
  if (pair < MIN_FRACTION * 2) return state;
  const first = Math.min(pair - MIN_FRACTION, Math.max(MIN_FRACTION, fraction));
  const sizes = replaceAt(replaceAt(state.sizes, index, first), index + 1, pair - first);
  return { ...state, sizes };
}

/** @public */
export function focusGroup(state, n) {
  if (!validGroup(state, n)) return state;
  return { ...state, focused: n };
}

function edgeOf(fx, fy) {
  const right = fx - (1 - EDGE_ZONE);
  const down = fy - (1 - EDGE_ZONE);
  if (right < 0 && down < 0) return null;
  if (right >= down) return "right";
  return "down";
}

/** @public */
export function dropZone(point, rects) {
  for (let group = 0; group < rects.length; group += 1) {
    const rect = rects[group];
    const inside =
      point.x >= rect.x &&
      point.x < rect.x + rect.width &&
      point.y >= rect.y &&
      point.y < rect.y + rect.height;
    if (inside)
      return {
        group,
        edge: edgeOf((point.x - rect.x) / rect.width, (point.y - rect.y) / rect.height),
      };
  }
  return null;
}

/** @public */
export function serialize(state) {
  return JSON.stringify({
    dir: state.dir,
    groups: state.groups,
    sizes: state.sizes,
    focused: state.focused,
  });
}

function restoreGroup(entry, ids, keys) {
  if (
    !entry ||
    typeof entry !== "object" ||
    typeof entry.id !== "string" ||
    entry.id === "" ||
    ids.has(entry.id)
  )
    return null;
  if (!Array.isArray(entry.tabs)) return null;
  for (const tab of entry.tabs) {
    if (typeof tab !== "string" || tab === "" || keys.has(tab)) return null;
    keys.add(tab);
  }
  ids.add(entry.id);
  const active = entry.tabs.includes(entry.active) ? entry.active : (entry.tabs[0] ?? null);
  return { id: entry.id, tabs: [...entry.tabs], active };
}

function restoreSizes(sizes, count) {
  const usable =
    Array.isArray(sizes) &&
    sizes.length === count &&
    sizes.every((size) => Number.isFinite(size) && size > 0);
  if (!usable) return equalSizes(count);
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const fractions = sizes.map((size) => size / total);
  if (fractions.some((size) => size < MIN_FRACTION)) return equalSizes(count);
  return fractions;
}

function restore(data) {
  if (!data || typeof data !== "object" || (data.dir !== "row" && data.dir !== "column"))
    return null;
  if (!Array.isArray(data.groups) || data.groups.length < 1 || data.groups.length > MAX_GROUPS)
    return null;
  const ids = new Set();
  const keys = new Set();
  const groups = data.groups.map((entry) => restoreGroup(entry, ids, keys));
  if (groups.some((group) => group === null)) return null;
  const focused =
    Number.isInteger(data.focused) && data.focused >= 0 && data.focused < groups.length
      ? data.focused
      : 0;
  return { dir: data.dir, groups, sizes: restoreSizes(data.sizes, groups.length), focused };
}

/** @public */
export function parse(text) {
  try {
    return restore(JSON.parse(text)) ?? emptyState();
  } catch {
    return emptyState();
  }
}
