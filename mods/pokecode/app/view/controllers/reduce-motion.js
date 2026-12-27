const DEFAULTS = "/usr/bin/defaults";
const DEFAULTS_ARGS = ["read", "com.apple.universalaccess", "reduceMotion"];
const DEFAULTS_TIMEOUT_MS = 3000;

export function systemReduced(result) {
  return result?.code === 0 && String(result.stdout).trim() === "1";
}

export function focusGained(was, now) {
  return !was && now === true;
}

export function createReduceMotion({ exec, onChange }) {
  const state = { flag: false, system: false };
  let reading = null;

  const reduced = () => state.flag || state.system;

  function set(key, value) {
    const before = reduced();
    state[key] = value;
    if (before !== reduced()) onChange(reduced());
  }

  function read() {
    if (reading !== null) return reading;
    reading = exec(DEFAULTS, DEFAULTS_ARGS, { timeout: DEFAULTS_TIMEOUT_MS })
      .then(systemReduced, () => false)
      .then((value) => set("system", value))
      .finally(() => {
        reading = null;
      });
    return reading;
  }

  function setFlag(value) {
    set("flag", value === true);
  }

  return { reduced, read, setFlag };
}
