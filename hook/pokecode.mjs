#!/usr/bin/env node

import { readFileSync, writeSync } from "node:fs";

const harnessFlag = (args) => {
  const at = args.indexOf("--harness");
  if (at < 0) return "claude";
  return args[at + 1] ?? "";
};

const readPayload = () => {
  try {
    return JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return null;
  }
};

const skipped = () => process.env.POKECODE_SKIP === "1";

const harness = harnessFlag(process.argv.slice(2));
let answered = false;

const answerAnyway = () => {
  if (answered || harness !== "antigravity") return;
  try {
    writeSync(1, "{}\n");
  } catch {
    process.exit(0);
  }
};

const load = async () => {
  try {
    return await Promise.all([
      import("./pokecode/core/dispatch.mjs"),
      import("./pokecode/core/view.mjs"),
      import("./pokecode/harnesses/index.mjs"),
    ]);
  } catch (error) {
    if (harness !== "antigravity") throw error;
    answerAnyway();
    return process.exit(0);
  }
};

const [{ dispatch }, { viewState }, { loadHarness }] = await load();

const storeOf = async ({ id, stateful }) => {
  if (!stateful) return null;
  const { adapterStore } = await import("./pokecode/core/store.mjs");
  return adapterStore(id);
};

const run = async (adapter) => {
  const off = skipped();
  const payload = readPayload();
  const output = adapter.passOutput(payload, { view: off ? () => null : viewState });
  if (output) answered = writeSync(1, output) > 0;
  if (off) return;
  const store = await storeOf(adapter);
  for (const event of adapter.normalize(payload, process.env, store) ?? [])
    dispatch(event, adapter);
};

try {
  const adapter = await loadHarness(harness);
  if (adapter) await run(adapter);
} catch {
  answerAnyway();
  process.exit(0);
}
process.exit(0);
