const prefixed = (group, values) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [`${group}.${key}`, value]));

export const flatUi = ({ bench, names, ...rest }) => ({
  ...rest,
  ...prefixed("bench", bench),
  ...prefixed("names", names),
});

export const flatLook = ({ mode, style, sound, frames }) => ({
  mode,
  style,
  sound,
  ...prefixed("frames", frames),
});

/** @param {Set<string>} touched */
export function noteTouched(touched, before, after) {
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)]))
    if (before[key] !== after[key]) touched.add(key);
}

/** @param {Set<string>} touched */
export function keepTouched(saved, current, touched) {
  const flat = { ...saved };
  for (const key of touched) {
    delete flat[key];
    if (current[key] !== undefined) flat[key] = current[key];
  }
  const merged = {};
  for (const [key, value] of Object.entries(flat)) {
    const dot = key.indexOf(".");
    if (dot === -1) merged[key] = value;
    if (dot !== -1) (merged[key.slice(0, dot)] ??= {})[key.slice(dot + 1)] = value;
  }
  return merged;
}
