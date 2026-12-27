import { readTextFile, writeTextFile } from "herdr";

export async function writeHidden(path, text, known) {
  try {
    await writeTextFile(path, text, known);
  } catch {
    try {
      await writeTextFile(path, text, await readTextFile(path));
    } catch {}
  }
}
