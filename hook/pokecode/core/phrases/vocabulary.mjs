export const SURE_COMMANDS = [
  "cat",
  "sed",
  "awk",
  "grep",
  "rg",
  "ls",
  "wc",
  "xargs",
  "perl",
  "jq",
  "chmod",
  "mkdir",
  "pnpm",
  "npm",
  "npx",
  "node",
  "python",
  "python3",
  "git",
  "curl",
  "wget",
  "herdr-app",
  "vitest",
  "jest",
  "pytest",
  "mocha",
  "eslint",
  "tsc",
  "prettier",
  "knip",
  "adb",
  "ffmpeg",
  "magick",
];

export const FILLER = new Set([
  "the",
  "a",
  "an",
  "file",
  "files",
  "it",
  "this",
  "that",
  "its",
  "output",
  "contents",
  "content",
  "result",
  "results",
  "of",
  "in",
  "on",
  "to",
  "and",
]);

export const VERBS = new Set(
  "add apply build capture change check clean compare confirm convert copy count create delete display dump edit extract find fix format generate get inspect install list look make merge move open preview print read remove rename render replace restart review run scan search see set show sort start stop strip swap test trace update verify view write".split(
    " "
  )
);
export const IRREGULAR_ING = { format: "formatting" };
