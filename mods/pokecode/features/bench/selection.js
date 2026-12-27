export function emptySelection() {
  return { keys: new Set(), anchor: null };
}

export function single(key) {
  return { keys: new Set([key]), anchor: key };
}

export function focusOnly(focus) {
  if (focus === null) return emptySelection();
  return single(focus);
}

export function withFocus(selection, focus) {
  if (selection.keys.size > 0) return selection;
  return focusOnly(focus);
}

export function isKeyed(modifiers) {
  return modifiers?.shift === true || modifiers?.platform === true || modifiers?.control === true;
}

function order(rows, isSelectable) {
  return rows.filter(isSelectable).map((row) => row.key);
}

function between(keys, from, to) {
  const start = keys.indexOf(from);
  const end = keys.indexOf(to);
  if (start < 0 || end < 0) return [to];
  return keys.slice(Math.min(start, end), Math.max(start, end) + 1);
}

function toggle(selection, key) {
  const keys = new Set(selection.keys);
  if (!keys.delete(key)) keys.add(key);
  return { keys, anchor: key };
}

function extend(selection, keys, key, additive) {
  const range = between(keys, selection.anchor, key);
  if (additive) return { keys: new Set([...selection.keys, ...range]), anchor: selection.anchor };
  return { keys: new Set(range), anchor: selection.anchor };
}

function anchored(selection, keys) {
  return selection.anchor !== null && keys.includes(selection.anchor);
}

export function clickSelect(selection, rows, key, modifiers, isSelectable) {
  const keys = order(rows, isSelectable);
  if (!keys.includes(key)) return selection;
  const additive = modifiers?.platform === true || modifiers?.control === true;
  if (modifiers?.shift === true && anchored(selection, keys))
    return extend(selection, keys, key, additive);
  if (additive) return toggle(selection, key);
  return single(key);
}

export function pressSelect(selection, rows, key, modifiers, isSelectable) {
  if (isKeyed(modifiers)) return clickSelect(selection, rows, key, modifiers, isSelectable);
  if (selection.keys.has(key)) return selection;
  return single(key);
}

export function releaseSelect(selection, key, modifiers) {
  if (isKeyed(modifiers) || selection.keys.size < 2 || !selection.keys.has(key)) return selection;
  return single(key);
}

export function secondarySelect(selection, key) {
  if (selection.keys.has(key)) return selection;
  return single(key);
}

export function extendTo(selection, rows, focus, isSelectable) {
  const keys = order(rows, isSelectable);
  if (!keys.includes(focus)) return selection;
  let from = selection;
  if (!anchored(selection, keys)) from = { ...selection, anchor: focus };
  return extend(from, keys, focus, false);
}

export function selectAll(rows, isSelectable, focus = null) {
  const keys = order(rows, isSelectable);
  if (keys.length === 0) return emptySelection();
  let anchor = keys[0];
  if (keys.includes(focus)) anchor = focus;
  return { keys: new Set(keys), anchor };
}

export function inOrder(selection, rows, isSelectable) {
  return rows.filter((row) => isSelectable(row) && selection.keys.has(row.key));
}

export function prune(selection, rows) {
  const live = new Set(rows.map((row) => row.key));
  const keys = new Set([...selection.keys].filter((key) => live.has(key)));
  let anchor = selection.anchor;
  if (anchor !== null && !live.has(anchor)) anchor = null;
  if (keys.size === selection.keys.size && anchor === selection.anchor) return selection;
  return { keys, anchor };
}
