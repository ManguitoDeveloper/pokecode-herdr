import { appHome, home, readTextFile } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import { writeHidden } from "../../../shared/lib/io/hidden.js";

const KEPT_MS = 7 * 24 * 60 * 60 * 1000;
const DRIFT_MS = 60 * 1000;

const PRIVATE_DIR = 'umask 077; mkdir -p "$1" && chmod 700 "$1"';
const FILES_THERE = 'for file do [ -f "$file" ] && printf "%s\\n" "$file"; done; true';

function waitingFolder() {
  const app = appHome();
  const root = app === `${home()}/.config/herdr-app` ? home() : app;
  return `${root}/.local/state/pokecode/waiting`;
}

export async function existing(paths = []) {
  if (paths.length === 0) return [];
  const { stdout } = await exec("sh", ["-c", FILES_THERE, "sh", ...paths]);
  return stdout.split("\n").filter(Boolean);
}

function recordsOf(text) {
  try {
    return Object.entries(JSON.parse(text ?? "{}"));
  } catch {
    return [];
  }
}

export function createWaitingFile(now = () => Date.now()) {
  let known = null;
  let made = false;
  const path = () => `${waitingFolder()}/waiting.json`;

  async function put(text) {
    if (!made) await exec("sh", ["-c", PRIVATE_DIR, "sh", waitingFolder()]);
    await writeHidden(path(), text, known);
    if (!made) await exec("chmod", ["600", path()]);
    made = true;
  }

  async function write(held) {
    const empty = Object.keys(held).length === 0;
    const text = empty ? null : JSON.stringify(held);
    if (text === known) return;
    if (empty) await exec("rm", ["-f", path()]);
    if (!empty) await put(text);
    known = text;
  }

  return {
    write,
    async read() {
      known = await readTextFile(path()).catch(() => null);
      const found = recordsOf(known);
      const fresh = found.filter(([, draft]) => {
        const age = now() - draft?.at;
        return age < KEPT_MS && age >= -DRIFT_MS;
      });
      if (fresh.length !== found.length) await write(Object.fromEntries(fresh));
      return new Map(fresh);
    },
  };
}
