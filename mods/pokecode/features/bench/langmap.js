const GRAMMAR_BY_EXTENSION = {
  js: "js",
  jsx: "js",
  ts: "js",
  tsx: "js",
  mjs: "js",
  cjs: "js",
  mts: "js",
  cts: "js",
  json: "json",
  jsonc: "json",
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  yml: "yaml",
  yaml: "yaml",
  py: "python",
  rs: "rust",
  sql: "sql",
  sh: "bash",
  zsh: "bash",
  bash: "bash",
  css: "css",
  scss: "css",
  less: "css",
  html: "html",
  htm: "html",
  xml: "xml",
  svg: "xml",
  plist: "xml",
  go: "go",
  java: "java",
};

const GRAMMAR_BY_NAME = {
  ".zshrc": "bash",
  ".zshenv": "bash",
  ".zprofile": "bash",
  ".bashrc": "bash",
  ".bash_profile": "bash",
};

export function grammarFor(path) {
  const name = String(path ?? "")
    .toLowerCase()
    .split("/")
    .pop();
  const byName = GRAMMAR_BY_NAME[name];
  if (byName) return byName;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  return GRAMMAR_BY_EXTENSION[name.slice(dot + 1)] ?? null;
}
