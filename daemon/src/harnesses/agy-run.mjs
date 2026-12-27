import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, isAbsolute } from "node:path";

const DRAIN_MS = 200;
/** @type {NodeJS.Signals} */
const KILL_SIGNAL = "SIGKILL";

const failureOf = (reason, message) => Object.assign(new Error(message), { reason });

function killGroup(child) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, KILL_SIGNAL);
  } catch {
    child.kill(KILL_SIGNAL);
  }
}

/** @param {Record<string, string | undefined>} env */
export function agyEnv(env) {
  const home = env.HOME ?? homedir();
  const path = (env.PATH ?? "").split(delimiter).filter(isAbsolute).join(delimiter);
  return { HOME: home, PATH: path };
}

/**
 * @param {string} binary
 * @param {readonly string[]} args
 * @param {{ label: string, cwd: string, env: Record<string, string>, signal?: AbortSignal, timeoutMs: number, maxBytes: number }} options
 * @returns {Promise<string>}
 */
export function runAgy(binary, args, { label, cwd, env, signal, timeoutMs, maxBytes }) {
  const timedOut = failureOf("timeout", `${label} timed out`);
  const notStarted = failureOf("failed", `${label} could not be started`);
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(timedOut);
    const child = spawn(binary, args, {
      cwd,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const chunks = [];
    let size = 0;
    let failure = null;
    let exited = false;
    let drain = null;

    const stop = (reason) => {
      failure ??= reason;
      if (!exited) killGroup(child);
      child.stdout?.destroy();
    };
    const onAbort = () => stop(timedOut);
    const limit = setTimeout(onAbort, timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout?.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) return stop(failureOf("too_large", `${label} printed too much`));
      chunks.push(chunk);
    });
    child.on("error", () => stop(notStarted));
    child.on("exit", () => {
      killGroup(child);
      exited = true;
      drain = setTimeout(() => child.stdout?.destroy(), DRAIN_MS);
    });
    child.on("close", (code) => {
      clearTimeout(limit);
      clearTimeout(drain);
      signal?.removeEventListener("abort", onAbort);
      if (failure === null && code > 0)
        failure = failureOf("failed", `${label} exited with code ${code}`);
      if (failure === null && code !== 0) failure = notStarted;
      if (failure !== null) return reject(failure);
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
  });
}
