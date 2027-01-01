/** @import { PokeCode } from "../pokecode.js" */
import { spaces, panes, terminalRows } from "herdr";
import { BIND_POLL_MS, BIND_WAIT_MS } from "../../../features/chat/utils/tabs.js";
import { exec } from "../../../shared/lib/io/commands.js";

const ROWS_MAX = 128;

/** @typedef {{ space: string, tab: string, terminal: string, title: string, cwd: string, screen: string | null }} Blank */
/** @typedef {{ blank: Blank | null, spaces: string[] }} Left */

const unslashed = (path) => path?.replace(/(?<=.)\/+$/, "");

function screenOf(terminal) {
  const read = terminalRows(terminal, 0, ROWS_MAX);
  if (!read || read.total > ROWS_MAX) return null;
  const rows = read.rows.map((row) =>
    row.cells
      .map((cell) => cell.text || " ")
      .join("")
      .trimEnd()
  );
  return rows.join("\n").trimEnd() || null;
}

async function namesOf(folder) {
  const real = await exec("/bin/realpath", ["--", folder]).catch(() => null);
  const names = real?.code === 0 ? [folder, real.stdout.replace(/\n$/, "")] : [folder];
  return names.map(unslashed);
}

function idleShell(tab, names) {
  const [pane, ...others] = panes().filter((candidate) => candidate.tab === tab);
  if (!pane?.terminal || others.length > 0) return null;
  const idle = pane.program?.shell === true && !pane.status && !pane.app;
  return idle && names.includes(unslashed(pane.cwd)) ? pane : null;
}

function blankOf(space, names) {
  const tab = space.tabs[0]?.id;
  const pane = tab ? idleShell(tab, names) : null;
  if (pane === null) return null;
  const { terminal, title, cwd } = pane;
  return { space: space.id, tab, terminal, title, cwd, screen: screenOf(terminal) };
}

/** @param {Blank} blank */
function isSameShell(blank) {
  const space = spaces().find((entry) => entry.id === blank.space);
  const tab = space?.tabs.find((entry) => entry.id === blank.tab);
  if (!tab || tab.named) return false;
  const pane = idleShell(blank.tab, [unslashed(blank.cwd)]);
  if (pane?.terminal !== blank.terminal || pane.title !== blank.title) return false;
  return blank.screen === null || screenOf(blank.terminal) === blank.screen;
}

/** @param {Blank} blank */
export const isUntouched = (blank) => blank.screen !== null && isSameShell(blank);

/** @param {Left} left */
function blankLeft(left, names) {
  if (left.blank) return isSameShell(left.blank) ? left.blank : null;
  const found = spaces()
    .filter((space) => left.spaces.includes(space.id) && !space.tabs[0]?.named)
    .map((space) => blankOf(space, names))
    .find(Boolean);
  return found ? { ...found, screen: null } : null;
}

/** @param {PokeCode} shell @param {Left | null} [left] */
export async function addSpace(shell, folder, focus, left = null) {
  const made = {
    seen: false,
    blank: /** @type {Blank | null} */ (null),
    left: /** @type {Left | null} */ (null),
  };
  const reused = left && blankLeft(left, await namesOf(folder));
  if (reused) return { seen: true, blank: reused, left };
  const before = new Set(spaces().map((space) => space.id));
  if (shell.write("space.new", { folder, focus }) === false) return made;
  const names = await namesOf(folder);
  for (let waited = 0; waited <= BIND_WAIT_MS; waited += BIND_POLL_MS) {
    const fresh = spaces().filter((space) => !before.has(space.id));
    made.seen ||= fresh.length > 0;
    made.blank = fresh.map((space) => blankOf(space, names)).find(Boolean) ?? null;
    if (fresh.length > 0) made.left = { blank: made.blank, spaces: fresh.map((space) => space.id) };
    if (made.blank !== null && (made.blank.screen !== null || !focus)) return made;
    await shell.cx.sleep(BIND_POLL_MS);
  }
  return made;
}
