export const ANTIGRAVITY_MODES = Object.freeze(
  [
    {
      value: "default",
      label: "Default",
      short: "Default",
      detail: "Asks before edits and commands",
    },
    {
      value: "acceptEdits",
      label: "Accept-edits mode",
      short: "Edits",
      detail: "File edits auto-approved",
    },
    { value: "plan", label: "Plan mode", short: "Plan", detail: "Research & plan only" },
    {
      value: "auto",
      label: "Auto mode",
      short: "Auto",
      detail: "Edits & safe commands auto-approved",
    },
  ].map((entry) => Object.freeze(entry))
);

export const ANTIGRAVITY_COMMANDS = Object.freeze(
  [
    {
      name: "add-dir",
      description: "Add a directory to the workspace",
      argumentHint: "<path>",
      origin: "builtin",
    },
    {
      name: "agents",
      description: "Inspect subagents and list custom agents",
      argumentHint: "",
      origin: "builtin",
    },
    {
      name: "artifact",
      description: "View and review artifacts",
      argumentHint: "",
      origin: "builtin",
    },
    {
      name: "btw",
      description: "Ask a side question without interrupting the current task",
      argumentHint: "<question>",
      origin: "builtin",
    },
    {
      name: "changelog",
      description: "Show release notes and changes",
      argumentHint: "",
      origin: "builtin",
    },
    { name: "effort", description: "Set Effort", argumentHint: "", origin: "builtin" },
    { name: "help", description: "Show Antigravity's help", argumentHint: "", origin: "builtin" },
    { name: "model", description: "Switch Model", argumentHint: "", origin: "builtin" },
    { name: "resume", description: "Switch conversations", argumentHint: "", origin: "builtin" },
  ].map((entry) => Object.freeze(entry))
);

export const ANTIGRAVITY_EFFORTS = Object.freeze(["low", "medium", "high", "xhigh", "max"]);
