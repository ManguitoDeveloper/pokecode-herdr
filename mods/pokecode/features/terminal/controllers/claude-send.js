import { stripHidden } from "../../../shared/utils/file-names.js";
import { notRunning } from "../utils/chat.js";
import { CLAUDE_COPY } from "../utils/reader/reader.constants.js";
import { STATES, readScreen } from "../utils/screen-state.js";
import { cleanTyped } from "../utils/typed-text.js";
import { HOLD_MS } from "./typed-check.js";
import {
  DONE_LIMIT_MS,
  NOT_SUBMITTED,
  SOMEONE_TYPING,
  UNCHECKED,
  draftKept,
  movedOn,
} from "./typed-send.js";

export const HIDDEN_SHELL =
  "A hidden character or a space sits before the !, which would run a command. " +
  "Remove it and send again.";

const NAME = "Claude Code";
const GATED = new Set(["idle", "working"]);
const MOVED = /, not (?:idle|working)$/;
const SHELLS = new Set(["sh", "bash", "zsh", "fish", "dash", "ksh", "tcsh", "csh", "nu", "pwsh"]);
export const IF_LIMIT_MS = 2500;
const COLLAPSED = /\[(?:Pasted text|Image)/;

const isShellName = (name) => SHELLS.has(String(name ?? "").replace(/^-/, ""));

const baseName = (path) => String(path).split("/").at(-1);

const isClaudePath = (path) =>
  baseName(path) === "claude" || String(path).endsWith("/claude-code/cli.js");

const isClaude = (program) =>
  program?.name === "claude" || (program?.argv ?? []).slice(0, 2).some(isClaudePath);

export const programOf = (program) => ({
  shell: isShellName(program?.name),
  claude: isClaude(program),
});

export const hidesShellLine = (text) =>
  !text.startsWith("!") && stripHidden(cleanTyped(text)).trimStart().startsWith("!");

const squashed = (text) => text.replace(/\s+/g, "");

function echoes(screen, text) {
  const rows = screen.split("\n").map((row) => row.trim());
  const wanted = squashed(`❯${text}`);
  return rows.filter(
    (row, at) => row.startsWith("❯") && squashed(rows.slice(at).join("")).startsWith(wanted)
  ).length;
}

const flagged = (message, flag) => Object.assign(new Error(message), { [flag]: true });

function lateFailure({ before, after, text }) {
  const { state, draft } = readScreen(after);
  const typed = draft !== null && !draft.empty;
  if (typed && squashed(draft.text) === squashed(text)) return flagged(NOT_SUBMITTED, "unsent");
  if (echoes(after, text) > echoes(before, text)) return null;
  if (state === STATES.dialog && text.startsWith("/")) return null;
  if (typed && !COLLAPSED.test(draft.text)) return new Error(draftKept(NAME));
  if (draft?.empty === true && after === before) return new Error(SOMEONE_TYPING);
  return flagged(UNCHECKED, "unchecked");
}

/** @param {{ [key: string]: any }} options */
export function createClaudeSend({ sendWithin, read, factsOf, guard, sleep, now }) {
  async function facts(address, lost = null) {
    const seen = await factsOf(address).catch((error) => {
      throw lost ?? error;
    });
    if (seen.shell || (seen.state === null && !seen.claude)) throw new Error(notRunning(NAME));
    guard(address);
    return seen;
  }

  async function limited(args, ms) {
    const at = now();
    try {
      await sendWithin(args, ms);
      return false;
    } catch (error) {
      if (now() - at < ms) throw error;
      return true;
    }
  }

  async function command(address, text, state) {
    if (!GATED.has(state)) return limited(["send", "--", address, text], DONE_LIMIT_MS);
    return limited(["send", "--if", state, "--", address, text], IF_LIMIT_MS);
  }

  async function attempt(address, text, before) {
    const { state } = await facts(address);
    if (state === "blocked") throw new Error(CLAUDE_COPY.asking);
    guard(address);
    if (!(await command(address, text, state))) return;
    await sleep(HOLD_MS);
    await facts(address, flagged(UNCHECKED, "unchecked"));
    const after = await read(address).catch(() => {
      throw flagged(UNCHECKED, "unchecked");
    });
    const failure = lateFailure({ before, after, text });
    if (failure !== null) throw failure;
  }

  return {
    command,
    alive: facts,
    async message(address, text, before) {
      try {
        await attempt(address, text, before);
      } catch (error) {
        if (!MOVED.test(error.message)) throw error;
        await attempt(address, text, before).catch((again) => {
          if (!MOVED.test(again.message)) throw again;
          throw new Error(movedOn(NAME));
        });
      }
    },
    async force(address, text) {
      return !(await limited(["send", "--force", "--", address, text], DONE_LIMIT_MS));
    },
  };
}
