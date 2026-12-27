/** @import { Harness } from "./harness.types.js" */

/** @type {Readonly<Harness>} */
export const CLAUDE = Object.freeze({
  id: "claude",
  name: "Claude Code",
  team: Object.freeze({ id: "krabby", name: "Team Krabby", tone: "teamKrabby" }),
  mascot: Object.freeze({ id: "krabby", species: "0098" }),
  run: Object.freeze(["claude"]),
  programKeys: Object.freeze(["claude"]),
  herdrApps: Object.freeze(["claude-code"]),
  resume: Object.freeze({ flag: "--resume", id: /^[A-Za-z0-9_-]{1,80}$/ }),
  askTools: Object.freeze(["AskUserQuestion"]),
  planTools: Object.freeze(["ExitPlanMode"]),
  modelPrefix: "claude-",
  modelFamilies: Object.freeze(["opus", "sonnet", "haiku", "fable"]),
  roleFolders: Object.freeze([Object.freeze({ folder: ".claude/agents", suffix: ".md" })]),
  builtinTypes: Object.freeze([]),
  capabilities: Object.freeze({
    engineChat: true,
    compose: true,
    stop: true,
    answer: true,
    modeSwitch: true,
    modelPicker: true,
    slashCommands: true,
    usageQuota: true,
    usageTokens: true,
    progressTasks: true,
    compactCue: true,
    sessionEnd: true,
    toolFailureCue: true,
  }),
});
