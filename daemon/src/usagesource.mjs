import { sessionEnv } from "./env.mjs";
import { accountId, entryFromUsage } from "./limits.mjs";
import { pushable } from "./session.mjs";

const MINUTE = 60_000;
const USAGE_CALL = "usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET";
const SECRET_PATTERNS = [
  /sk-ant-[\w-]+/g,
  /Bearer\s+[\w.~+/=-]+/gi,
  /(?:token|key|secret)["']?\s*[:=]\s*["']?[\w.~+/=-]{12,}/gi,
];

const DEFAULTS = {
  everyMs: 5 * MINUTE,
  minGapMs: 20_000,
  timeoutMs: 20_000,
  backoffBaseMs: 30_000,
  backoffMaxMs: 10 * MINUTE,
  now: () => Date.now(),
  claudePath: null,
  accountKey: null,
  onAccount: () => {},
  onEntry: () => {},
  onError: () => {},
};

const defaultSdk = () => import("@anthropic-ai/claude-agent-sdk");

export function scrub(text) {
  return SECRET_PATTERNS.reduce(
    (clean, pattern) => clean.replace(pattern, "[hidden]"),
    String(text)
  );
}

function within(promise, ms) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("the usage call timed out")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function drain(handle) {
  try {
    for await (const message of handle) {
      if (message === undefined) return;
    }
  } catch {
    return;
  }
}

export function createUsageSource(options) {
  const config = { ...DEFAULTS, ...options };
  const getSdk = options.getSdk ?? defaultSdk;
  let inflight = null;
  let nextAt = 0;
  let failures = 0;
  let periodic = null;
  let trailing = null;
  let stopped = false;

  function queryOptions() {
    const base = {
      cwd: config.cwd,
      settingSources: [],
      persistSession: false,
      env: sessionEnv("usage", { base: config.env, phonePing: false }),
    };
    if (config.claudePath === null) return base;
    return { ...base, pathToClaudeCodeExecutable: config.claudePath };
  }

  async function ask() {
    const { query } = await getSdk();
    const input = pushable();
    const handle = query({ prompt: input, options: queryOptions() });
    drain(handle);
    try {
      return await within(
        Promise.all([handle.accountInfo(), handle[USAGE_CALL]({ skipBehaviors: true })]),
        config.timeoutMs
      );
    } finally {
      input.end();
      handle.close();
    }
  }

  function settled(info, response) {
    config.onAccount(info);
    const account = accountId(info, config.accountKey);
    config.onEntry({ account, entry: entryFromUsage(response, { account, at: config.now() }) });
  }

  async function run() {
    nextAt = config.now() + config.minGapMs;
    try {
      const [info, response] = await ask();
      failures = 0;
      settled(info, response);
      return true;
    } catch (error) {
      nextAt = config.now() + Math.min(config.backoffMaxMs, config.backoffBaseMs * 2 ** failures);
      failures += 1;
      config.onError(new Error(scrub(error instanceof Error ? error.message : error)));
      return false;
    }
  }

  function later() {
    if (trailing !== null || stopped) return;
    trailing = setTimeout(
      () => {
        trailing = null;
        refresh();
      },
      Math.max(0, nextAt - config.now())
    );
    trailing.unref();
  }

  function refresh() {
    if (stopped) return Promise.resolve(false);
    if (inflight !== null) return inflight;
    if (config.now() < nextAt) {
      later();
      return Promise.resolve(false);
    }
    inflight = run().finally(() => {
      inflight = null;
    });
    return inflight;
  }

  return {
    refresh,
    watch(on) {
      clearInterval(periodic);
      periodic = null;
      if (on !== true) return;
      periodic = setInterval(refresh, config.everyMs);
      periodic.unref();
      refresh();
    },
    busy: () => inflight !== null,
    state: () => ({ failures, nextAt }),
    stop() {
      stopped = true;
      clearInterval(periodic);
      clearTimeout(trailing);
      trailing = null;
    },
  };
}
