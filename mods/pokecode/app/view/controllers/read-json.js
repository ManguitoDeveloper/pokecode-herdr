import { readTextFile } from "herdr";

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function readJson(path) {
  return parseJson(await readTextFile(path));
}

export async function readWhole(path, settled) {
  const text = await readTextFile(path);
  const value = parseJson(text);
  return { value, torn: value === null && text !== null && !settled };
}
