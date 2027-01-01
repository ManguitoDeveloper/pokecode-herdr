/** @import { PokeCode } from "../pokecode.js" */
import { appHome, readTextFile } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import { within } from "../../../shared/lib/clock/within.js";
import { createLateRead, Unread } from "../../../shared/lib/io/late-read.js";
import { loadPokecode, LOOK_FILE } from "../../../shared/theme/tokens.js";
import { bootMarker } from "../../../features/sidebar/utils/default-space.js";
import { readLook } from "../../../features/look/controllers/mode.js";
import { followLook } from "../../../features/look/utils/appearance.js";
import { parseObject } from "../../../features/bench/benchmodel.js";
import { readBenchText } from "../../../features/bench/benchsettings.js";
import { setTerminalLayout } from "../../../shared/store/terminal-layout.js";
import { lookDeps } from "./look.js";

const NEEDED_MS = 5000;
const OPTIONAL_MS = 3000;
const CHROME_LOOK_MS = 1000;
const BOOT_TRIES = 6;

/** @param {PokeCode} shell */
export async function readStart(shell) {
  const loaded = await readConfig(shell);
  if (loaded === null) return null;
  const report = (error) => shell.game.readFailed?.(error);
  const late = (read, limit) => createLateRead(shell.clock, read, limit);
  const sources = {
    boot: late(readBoot, { tries: BOOT_TRIES }),
    alive: late(() => readTextFile(shell.alivePath)),
    look: late(() => readLook(readTextFile, shell.base)),
    roots: late(loadRoots),
    ui: late(() => readUi(shell)),
  };
  await Promise.all(
    Object.values(sources).map((source) => source.first(OPTIONAL_MS).catch(report))
  );
  const looks = [];
  sources.look.settle((value) => looks.push(value));
  const [stored] = looks;
  const fallbackLook = stored ?? (await readLook(async () => null, shell.base));
  if (stored) {
    const readOnlyHerdr = loaded.pokecode.readOnlyHerdr === true;
    const deps = { ...lookDeps(shell), readOnlyHerdr, failed: report };
    await within(shell.clock, OPTIONAL_MS, followLook(stored.mode, deps)).catch(report);
  }
  return { ...loaded, sources, fallbackLook };
}

/** @param {PokeCode} shell */
async function readConfig(shell) {
  if (shell.configRead) return shell.configRead;
  const read = (path) =>
    path.endsWith(`/${LOOK_FILE}`)
      ? within(shell.clock, CHROME_LOOK_MS, readTextFile(path)).catch(() => null)
      : readTextFile(path);
  const reading = loadPokecode(read, shell.base).then((loaded) => {
    shell.configRead = loaded;
    return loaded;
  });
  return within(shell.clock, NEEDED_MS, reading);
}

async function readBoot() {
  const marker = await bootMarker(exec);
  if (marker === null) throw new Unread();
  return marker;
}

async function loadRoots() {
  const settings = parseObject(await readBenchText(readTextFile, appHome()));
  setTerminalLayout(settings?.terminalLayout);
  const root = settings?.workspaceRoot;
  if (typeof root === "string" && root.startsWith("/")) return { explorer: root };
  return { explorer: null };
}

function parsed(text) {
  try {
    return JSON.parse(text ?? "null");
  } catch {
    return null;
  }
}

/** @param {PokeCode} shell */
async function readUi(shell) {
  const text = await readTextFile(shell.uiPath);
  if (parsed(text)?.width > 0) return { text, width: null };
  const old = parsed(await readTextFile(`${shell.base}/.chat.json`));
  return { text, width: old?.width > 0 ? old.width : null };
}
