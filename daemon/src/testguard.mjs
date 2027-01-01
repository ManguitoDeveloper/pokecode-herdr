import { realpathSync } from "node:fs";
import { homedir, userInfo } from "node:os";

function resolved(folder) {
  try {
    return realpathSync(folder);
  } catch {
    return folder;
  }
}

export function testEngineRefusal({
  env = process.env,
  home = homedir(),
  account = userInfo().homedir,
} = {}) {
  if (env.NODE_TEST_CONTEXT === undefined) return null;
  if (resolved(home) !== resolved(account)) return null;
  return "a test engine was given the real home folder; start it with a scratch HOME";
}
