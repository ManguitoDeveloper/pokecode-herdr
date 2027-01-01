import { spawn } from "node:child_process";

export const CHILD_EXIT_MS = 4000;
const KILL_WAIT_MS = 1000;
const DRAIN_MS = 500;
const SAID_KEPT = 2000;

export function settleWithin(promise, ms) {
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function createChild() {
  let child = null;
  let said = "";
  let exited = Promise.resolve();
  let drained = Promise.resolve();

  function launch({ command, args, cwd, env, signal }) {
    child = spawn(command, args, { cwd, env, signal, stdio: "pipe", windowsHide: true });
    child.stderr?.on("data", (chunk) => {
      said = `${said}${chunk}`.slice(-SAID_KEPT);
    });
    child.stderr?.on("error", () => {});
    drained = new Promise((resolve) => child.stderr?.once("close", resolve));
    exited = new Promise((resolve) => {
      child.once("exit", resolve);
      child.on("error", () => {
        if (child.pid === undefined) resolve(null);
      });
    });
    return child;
  }

  async function explain(text) {
    await settleWithin(drained, DRAIN_MS);
    return [text, said.trim()].filter(Boolean).join("\n");
  }

  async function end(limitMs = CHILD_EXIT_MS) {
    const gone = exited.then(() => true);
    if (await settleWithin(gone, limitMs)) return;
    child.kill("SIGKILL");
    await settleWithin(gone, KILL_WAIT_MS);
  }

  return { launch, explain, end };
}
