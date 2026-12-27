import { harnessOfPane } from "../../../shared/lib/harness/harness.js";
import { REASONS, paneOf } from "../utils/chat.js";

const runsReason = (name) =>
  `${name} runs in this terminal. It keeps its chat view, so nothing is typed here`;

export const SHELL_REASONS = Object.freeze({
  noTerminal: REASONS.noTerminal,
  readOnly: "Herdr is read-only, so nothing can be typed into the terminal",
  noHc: "hc is not installed, so nothing can be typed into the terminal",
  claude: runsReason("Claude Code"),
  gone: "This terminal is not in this tab any more",
  notPrompt: "Only works at a shell prompt",
});

/** @param {{ readOnly: boolean, available: boolean, address: string | null, isShell: (address: string) => boolean, name?: string | null }} state */
export function shellReasonOf({ readOnly, available, address, isShell, name = null }) {
  if (address === null || address === undefined) return SHELL_REASONS.noTerminal;
  if (readOnly === true) return SHELL_REASONS.readOnly;
  if (available !== true) return SHELL_REASONS.noHc;
  if (isShell(address) !== true) return name === null ? SHELL_REASONS.claude : runsReason(name);
  return null;
}

export function readReasonOf({ available, address }) {
  if (address === null || address === undefined) return SHELL_REASONS.noTerminal;
  if (available !== true) return SHELL_REASONS.noHc;
  return null;
}

export function shellPane(pane, files, claude = new Set()) {
  return (
    pane.terminal !== null &&
    pane.mod === undefined &&
    harnessOfPane(pane) === null &&
    !claude.has(pane.terminal) &&
    !files.has(pane.terminal)
  );
}

export function isShellTerminal(panes, files, address, claude = new Set()) {
  const pane = panes.find((candidate) => candidate.terminal === address);
  return pane !== undefined && shellPane(pane, files, claude);
}

export function shellView({ chip, terminal, panes, files, claude = new Set() }) {
  if (chip?.kind !== "terminal" || terminal !== null) return null;
  const pane = paneOf(panes, chip.tab, files);
  if (pane === null || !shellPane(pane, files, claude)) return null;
  return {
    address: pane.terminal,
    tab: chip.tab,
    title: chip.title,
    cwd: pane.cwd ?? null,
    program: pane.program?.name ?? null,
    agent: pane.status !== null,
  };
}

export function shellKey(shell) {
  if (!shell) return null;
  return [shell.address, shell.title, shell.cwd, shell.program, shell.agent];
}

function describe(text) {
  const line = String(text ?? "")
    .trim()
    .split("\n")[0];
  try {
    return JSON.parse(line)?.error?.message ?? line;
  } catch {
    return line;
  }
}

/** @param {{ hc: (args: string[]) => Promise<any>, readOnly?: boolean, available?: boolean, isShell?: (address: string) => boolean, nameOf?: (address: string) => string | null }} options */
export function createShellRoute({
  hc,
  readOnly = false,
  available = false,
  isShell = () => true,
  nameOf = () => null,
}) {
  let ready = available;
  let locked = readOnly === true;

  async function call(args) {
    const result = await hc(args);
    if (result.code !== 0)
      throw new Error(
        describe(result.stderr) ||
          describe(result.stdout) ||
          `hc ${args[0]} failed (${result.code})`
      );
    return result.stdout;
  }

  const reasonFor = (address) =>
    shellReasonOf({
      readOnly: locked,
      available: ready,
      address,
      isShell,
      name: nameOf(address),
    });

  function guard(address) {
    const reason = reasonFor(address);
    if (reason !== null) throw new Error(reason);
  }

  return {
    setAvailable(value) {
      ready = value === true;
    },
    setReadOnly(value) {
      locked = value === true;
    },
    reason: reasonFor,
    async read(address, lines = 0) {
      const reason = readReasonOf({ available: ready, address });
      if (reason !== null) throw new Error(reason);
      return String(await call(["read", "--lines", String(lines), "--", address]));
    },
    async send(address, text) {
      guard(address);
      await call(["send", "--", address, text]);
    },
    async keys(address, keys) {
      guard(address);
      await call(["keys", "--", address, ...keys]);
    },
  };
}
