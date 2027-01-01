import { lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { alive, stateDir } from "./state.mjs";

const MARKS = "asking";

const marksDir = () => join(stateDir(), MARKS);

const namesIn = (dir) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

export function mark(session) {
  const dir = marksDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (lstatSync(dir).isSymbolicLink()) throw new Error("the marks folder is a link");
  const path = join(dir, `${session}.${process.pid}`);
  rmSync(path, { force: true });
  writeFileSync(path, "", { flag: "wx", mode: 0o600 });
  process.on("exit", () => rmSync(path, { force: true }));
}

export function holding(session) {
  const dir = marksDir();
  const mine = namesIn(dir).filter((name) => name.startsWith(`${session}.`));
  const live = mine.filter((name) => alive(Number(name.slice(session.length + 1))));
  for (const name of mine) if (!live.includes(name)) rmSync(join(dir, name), { force: true });
  return live.length > 0;
}
