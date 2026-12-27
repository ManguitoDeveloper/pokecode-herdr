import { join } from "node:path";
import { ADAPTERS } from "./config.mjs";
import { ensurePrivateDirs, readJson, writeJson } from "./files.mjs";
import { safe, sessionLock } from "./ids.mjs";
import { withLock } from "./lock.mjs";

export const adapterStore = (harness) => {
  const dir = join(ADAPTERS, safe(harness));
  const update = (session, change) => {
    ensurePrivateDirs(ADAPTERS, dir);
    const path = join(dir, `${safe(session)}.json`);
    return withLock(sessionLock(dir, session), () => {
      const state = readJson(path) ?? {};
      const result = change(state);
      writeJson(path, state);
      return result;
    });
  };
  return { update };
};
