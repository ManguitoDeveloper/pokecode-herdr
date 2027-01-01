export const SETTINGS_FILE = "settings.json";

const ATTEMPTS = 2;

function parseSettings(text) {
  if (text === null) return {};
  try {
    const value = JSON.parse(text);
    if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
    return value;
  } catch {
    return null;
  }
}

async function attempt(mode, deps, path) {
  const text = await deps.readText(path);
  const settings = parseSettings(text);
  if (settings === null || settings.appearance === mode) return "done";
  await deps.writeText(
    path,
    `${JSON.stringify({ ...settings, appearance: mode }, null, 2)}\n`,
    text
  );
  return "written";
}

export async function followLook(mode, deps) {
  if (deps.readOnlyHerdr) return false;
  const path = `${deps.home}/${SETTINGS_FILE}`;
  let thrown = null;
  for (let tries = 0; tries < ATTEMPTS; tries += 1) {
    try {
      return (await attempt(mode, deps, path)) === "written";
    } catch (error) {
      thrown = error;
    }
  }
  deps.failed?.(thrown);
  return false;
}
