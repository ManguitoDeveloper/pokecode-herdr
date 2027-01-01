#!/usr/bin/env node

const skipped = () =>
  process.env.POKECODE_SKIP === "1" ||
  Boolean(process.env.CLAUDE_AGENT_SDK_CLIENT_APP) ||
  !process.env.HC_TERMINAL_ID;

const leave = () => process.exit(0);

for (const event of ["SIGTERM", "SIGINT", "SIGHUP", "uncaughtException", "unhandledRejection"])
  process.on(event, leave);
process.stdout.on("error", leave);

if (skipped()) leave();

try {
  const { run } = await import("./pokecode/ask/run.mjs");
  await run();
} catch {
  leave();
}
