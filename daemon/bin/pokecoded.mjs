import { readFileSync } from "node:fs";
import { createDaemon } from "../src/daemon.mjs";
import { AlreadyRunning } from "../src/lifecycle.mjs";
import { createState, stateDir } from "../src/state.mjs";
import { createTap } from "../src/tap.mjs";

const sdkPackage = JSON.parse(
  readFileSync(
    new URL("../node_modules/@anthropic-ai/claude-agent-sdk/package.json", import.meta.url),
    "utf8"
  )
);
const log = (line) => console.error(line);
const tapFile = process.env.POKECODE_TAP;

process.on("unhandledRejection", (reason) =>
  log(`unhandled rejection: ${reason instanceof Error ? reason.stack : String(reason)}`)
);

const daemon = await createDaemon({
  state: createState({ dir: stateDir() }),
  tap: tapFile ? createTap(tapFile) : null,
  warmAccount: process.env.POKECODE_WARM_ACCOUNT !== "0",
  versions: { sdk: sdkPackage.version, claude: sdkPackage.claudeCodeVersion ?? "unknown" },
  log,
});

try {
  const record = await daemon.run();
  log(`pokecoded listening on 127.0.0.1:${record.port} (ws ${record.wsPort})`);
} catch (error) {
  if (error instanceof AlreadyRunning) {
    log(error.message);
    process.exit(0);
  }
  throw error;
}
