import { spawn } from "node:child_process";
import { constants } from "node:os";
import { LIMITS } from "./protocol.mjs";

const BANG_TIMEOUT_MS = 600000;
const BANG_SHELL = "/bin/zsh";
export const TIMEOUT_CODE = 124;
export const SPAWN_FAILED_CODE = 127;

const KILL_GRACE_MS = 2000;
const FLUSH_MS = 200;
const DRAIN_MS = 200;
const SIGNAL_BASE = 128;

function createSink(capBytes) {
  const chunks = [];
  let size = 0;
  let cut = false;
  return {
    push(buffer) {
      const room = capBytes - size;
      if (buffer.length > room) cut = true;
      if (room <= 0) return;
      const piece = buffer.subarray(0, room);
      chunks.push(piece);
      size += piece.length;
    },
    cut: () => cut,
    text() {
      const text = Buffer.concat(chunks).toString("utf8");
      if (cut) return text.replace(/�+$/, "");
      return text;
    },
  };
}

function exitCodeOf(code, signal) {
  if (code !== null) return code;
  return SIGNAL_BASE + (constants.signals[signal] ?? 0);
}

function separator(text) {
  if (text === "" || text.endsWith("\n")) return "";
  return "\n";
}

function changed(last, next) {
  return Object.fromEntries(Object.entries(next).filter(([name, value]) => last[name] !== value));
}

/** @param {{ onItem?: (...args: any[]) => any, onPatch?: (...args: any[]) => any, [key: string]: any }} options */
export function runBang({
  id,
  command,
  cwd,
  env = process.env,
  shell = BANG_SHELL,
  timeoutMs = BANG_TIMEOUT_MS,
  capBytes = LIMITS.SHELL_OUTPUT_BYTES,
  flushMs = FLUSH_MS,
  killGraceMs = KILL_GRACE_MS,
  signal,
  onItem = () => {},
  onPatch = () => {},
}) {
  if (typeof command !== "string" || command.trim() === "") {
    return Promise.reject(Object.assign(new Error("empty command"), { code: "bad_args" }));
  }
  return new Promise((resolve) => {
    const out = createSink(capBytes);
    const err = createSink(capBytes);
    const sent = { stdout: "", stderr: "", cut: false };
    const timers = { flush: null, kill: null, limit: null, drain: null };
    const state = { timedOut: false, aborted: false, finished: false, spawnError: null };

    onItem({
      type: "shell",
      id,
      command,
      stdout: "",
      stderr: "",
      code: null,
      running: true,
      cut: false,
    });

    const snapshot = () => ({
      stdout: out.text(),
      stderr: err.text(),
      cut: out.cut() || err.cut(),
    });

    const flush = () => {
      timers.flush = null;
      const next = snapshot();
      const fields = changed(sent, next);
      Object.assign(sent, next);
      if (Object.keys(fields).length > 0) onPatch(id, fields);
    };

    const child = spawn(shell, ["-lc", command], {
      cwd,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const signalGroup = (name) => {
      try {
        process.kill(-child.pid, name);
      } catch {
        child.kill(name);
      }
    };

    const terminate = () => {
      if (state.finished || timers.kill) return;
      signalGroup("SIGTERM");
      timers.kill = setTimeout(() => signalGroup("SIGKILL"), killGraceMs);
    };

    const finish = (code, signalName) => {
      if (state.finished) return;
      state.finished = true;
      for (const timer of Object.values(timers)) clearTimeout(timer);
      child.stdout.destroy();
      child.stderr.destroy();
      signal?.removeEventListener("abort", onAbort);
      const final = snapshot();
      let stderr = final.stderr;
      let exit = exitCodeOf(code, signalName);
      if (state.spawnError) {
        stderr = state.spawnError.message;
        exit = SPAWN_FAILED_CODE;
      } else if (state.timedOut) {
        stderr = `${stderr}${separator(stderr)}timed out after ${Math.round(timeoutMs / 1000)}s\n`;
        exit = TIMEOUT_CODE;
      }
      const fields = { ...changed(sent, { ...final, stderr }), code: exit, running: false };
      onPatch(id, fields);
      resolve({
        id,
        command,
        stdout: final.stdout,
        stderr,
        code: exit,
        cut: final.cut,
        timedOut: state.timedOut,
        aborted: state.aborted,
      });
    };

    function onAbort() {
      state.aborted = true;
      terminate();
    }

    child.stdout.on("data", (buffer) => {
      out.push(buffer);
      timers.flush ??= setTimeout(flush, flushMs);
    });
    child.stderr.on("data", (buffer) => {
      err.push(buffer);
      timers.flush ??= setTimeout(flush, flushMs);
    });
    child.on("error", (error) => {
      state.spawnError = error;
      finish(null, null);
    });
    child.on("exit", (code, signalName) => {
      timers.drain = setTimeout(() => finish(code, signalName), DRAIN_MS);
    });
    child.on("close", (code, signalName) => finish(code, signalName));

    timers.limit = setTimeout(() => {
      state.timedOut = true;
      terminate();
    }, timeoutMs);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function bangContext({ command, stdout, stderr, code }) {
  const text = [
    `<bash-input>${command}</bash-input>`,
    `<bash-stdout>${stdout}</bash-stdout>`,
    `<bash-stderr>${stderr}</bash-stderr>`,
    `<bash-exit-code>${code}</bash-exit-code>`,
  ].join("");
  return {
    type: "user",
    message: { role: "user", content: text },
    parent_tool_use_id: null,
    shouldQuery: false,
  };
}
