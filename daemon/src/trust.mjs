import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const CLAUDE_STATE_FILE = join(homedir(), ".claude.json");

function accepts(projects, folders, folder) {
  let current = folder;
  for (;;) {
    if (folders.has(current)) return true;
    if (Object.hasOwn(projects, current) && projects[current]?.hasTrustDialogAccepted === true)
      return true;
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

export function createTrust({ file = CLAUDE_STATE_FILE, read = readFile, folders = [] } = {}) {
  const extra = new Set(
    Array.isArray(folders)
      ? folders.filter((folder) => typeof folder === "string" && folder.startsWith("/"))
      : []
  );
  return async (cwd) => {
    if (accepts({}, extra, cwd)) return true;
    try {
      const { projects } = JSON.parse(await read(file, "utf8"));
      return accepts(projects ?? {}, extra, cwd);
    } catch {
      return false;
    }
  };
}
