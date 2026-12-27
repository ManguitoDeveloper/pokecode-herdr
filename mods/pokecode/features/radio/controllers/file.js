export const MKDIR = "/bin/mkdir";

export function createTextFile({ path, readTextFile, writeTextFile }) {
  let known = null;
  let loaded = false;

  const read = async () => {
    try {
      known = await readTextFile(path);
    } catch {
      known = null;
    }
    loaded = true;
    return known;
  };

  const write = async (text) => {
    if (!loaded) await read();
    if (text === known) return true;
    try {
      await writeTextFile(path, text, known);
      known = text;
      return true;
    } catch {
      await read();
      try {
        await writeTextFile(path, text, known);
        known = text;
        return true;
      } catch {
        known = null;
        loaded = false;
        return false;
      }
    }
  };

  return { read, write };
}
