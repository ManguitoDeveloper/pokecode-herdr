import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";

const OPERATORS = ["&&", "||", "|&", ";", "|", "&", "(", ")"];
const REDIRECT = /(?:&>>?|<<<|>>|>\||<|>)&?/y;
const BRACE = /\{[^{}\s]*(?:,|\.\.)[^{}\s]*\}/y;
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SHELL_COMMAND_FLAG = /^-[A-Za-z]*c[A-Za-z]*$/;
const NO_FLAGS = new Set();
const MOVE_TARGET_FLAGS = new Set(["-t", "--target-directory"]);
const GIT_VALUE_FLAGS = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--exec-path",
]);
const MAX_DEPTH = 2;

const WRAPPERS = new Map([
  ["sudo", new Set(["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T"])],
  ["env", new Set(["-u", "-C", "-S"])],
  ["nice", new Set(["-n"])],
  ["command", NO_FLAGS],
  ["builtin", NO_FLAGS],
  ["nohup", NO_FLAGS],
  ["time", NO_FLAGS],
  ["exec", NO_FLAGS],
]);

function readDouble(input, start, word) {
  let i = start;
  while (i < input.length && input[i] !== '"') {
    const ch = input[i];
    if (ch === "\\" && '$`"\\\n'.includes(input[i + 1] ?? "x")) {
      if (input[i + 1] !== "\n") word.text += input[i + 1];
      i += 2;
      continue;
    }
    if (ch === "$" || ch === "`") word.expand = true;
    word.text += ch;
    i += 1;
  }
  return i + 1;
}

function skipHeredocs(input, start, heredocs) {
  let i = start;
  for (const { delim, strip } of heredocs.splice(0)) {
    while (i < input.length) {
      let end = input.indexOf("\n", i);
      if (end === -1) end = input.length;
      const line = input.slice(i, end);
      i = end + 1;
      if ((strip ? line.replace(/^\t+/, "") : line) === delim) break;
    }
  }
  return i;
}

export function tokenize(input) {
  const tokens = [];
  const heredocs = [];
  let word = null;
  let target = null;
  let i = 0;

  const begin = () => {
    word ??= { text: "", glob: false, expand: false, tilde: false };
    return word;
  };

  const flush = () => {
    if (word === null) return;
    const finished = word;
    word = null;
    if (target === "drop") target = null;
    else if (target !== null) {
      heredocs.push({ delim: finished.text, strip: target.strip });
      target = null;
    } else tokens.push({ kind: "word", ...finished });
  };

  const operator = (text) => {
    flush();
    target = null;
    tokens.push({ kind: "op", text });
  };

  const redirect = () => {
    if (word !== null && /^\d+$/.test(word.text)) word = null;
    else flush();
    if (input.startsWith("<<", i) && input[i + 2] !== "<") {
      const strip = input[i + 2] === "-";
      i += strip ? 3 : 2;
      target = { strip };
      return;
    }
    REDIRECT.lastIndex = i;
    i += REDIRECT.exec(input)[0].length;
    target = "drop";
  };

  while (i < input.length) {
    const ch = input[i];
    if (ch === "\\") {
      if (input[i + 1] !== "\n" && i + 1 < input.length) begin().text += input[i + 1];
      i += 2;
    } else if (ch === "'") {
      const end = input.indexOf("'", i + 1);
      const stop = end === -1 ? input.length : end;
      begin().text += input.slice(i + 1, stop);
      i = stop + 1;
    } else if (ch === '"') {
      i = readDouble(input, i + 1, begin());
    } else if (ch === "$" && input[i + 1] === "'") {
      i += 1;
    } else if (ch === "$" || ch === "`") {
      const current = begin();
      current.expand = true;
      current.text += ch;
      i += 1;
    } else if (ch === " " || ch === "\t" || ch === "\r") {
      flush();
      i += 1;
    } else if (ch === "#" && word === null) {
      const end = input.indexOf("\n", i);
      i = end === -1 ? input.length : end;
    } else if (ch === "\n") {
      operator("\n");
      i = skipHeredocs(input, i + 1, heredocs);
    } else if (ch === ">" || ch === "<" || (ch === "&" && input[i + 1] === ">")) {
      redirect();
    } else {
      const op = OPERATORS.find((candidate) => input.startsWith(candidate, i));
      if (op) {
        operator(op);
        i += op.length;
        continue;
      }
      const current = begin();
      if (current.text === "" && ch === "~") current.tilde = true;
      BRACE.lastIndex = i;
      if ("*?[".includes(ch) || (ch === "{" && BRACE.test(input))) current.glob = true;
      current.text += ch;
      i += 1;
    }
  }
  flush();
  return tokens;
}

function commandName(word) {
  if (word.glob || word.expand) return "";
  return basename(word.text);
}

function unwrap(words) {
  let i = 0;
  while (i < words.length) {
    if (ASSIGNMENT.test(words[i].text)) {
      i += 1;
      continue;
    }
    const valueFlags = WRAPPERS.get(commandName(words[i]));
    if (!valueFlags) break;
    i += 1;
    while (i < words.length && words[i].text.startsWith("-"))
      i += valueFlags.has(words[i].text) ? 2 : 1;
  }
  return words.slice(i);
}

function parseArgs(words, valueFlags = NO_FLAGS) {
  const flags = new Set();
  const values = new Map();
  const operands = [];
  let literal = false;
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (!literal && word.text === "--") {
      literal = true;
    } else if (literal || !word.text.startsWith("-") || word.text === "-") {
      operands.push(word);
    } else {
      const eq = word.text.startsWith("--") ? word.text.indexOf("=") : -1;
      const flag = eq === -1 ? word.text : word.text.slice(0, eq);
      flags.add(flag);
      if (valueFlags.has(flag)) {
        const value = eq === -1 ? words[++i] : { ...word, text: word.text.slice(eq + 1) };
        if (value) values.set(flag, value);
      }
    }
  }
  return { flags, values, operands };
}

function place(word, cwd) {
  const dynamic = word.glob || word.expand;
  const { text } = word;
  if (word.tilde) {
    if (text === "~" || text.startsWith("~/"))
      return { path: resolve(homedir(), text.slice(2)), dynamic };
    return { path: text, dynamic: true };
  }
  if (word.expand && (text.startsWith("$") || text.startsWith("`")))
    return { path: text, dynamic: true };
  if (isAbsolute(text)) return { path: resolve(text), dynamic };
  if (cwd === null) return { path: text, dynamic: true };
  return { path: resolve(cwd, text), dynamic };
}

function entry(op, from, to) {
  const found = { path: from.path, op };
  let dynamic = from.dynamic;
  if (to) {
    found.to = to.path;
    dynamic = dynamic || to.dynamic;
  }
  if (dynamic) found.glob = true;
  return found;
}

function removals(rest, cwd) {
  return parseArgs(rest).operands.map((word) => entry("delete", place(word, cwd)));
}

function gitRemovals(rest, cwd) {
  if (parseArgs(rest).flags.has("--cached")) return [];
  return removals(rest, cwd);
}

function moves(rest, cwd) {
  const { values, operands } = parseArgs(rest, MOVE_TARGET_FLAGS);
  const flagged = values.get("-t") ?? values.get("--target-directory");
  const destination = flagged ?? operands.at(-1);
  const sources = flagged ? operands : operands.slice(0, -1);
  if (!destination || sources.length === 0) return [];
  const into = place(destination, cwd);
  const intoFolder = flagged !== undefined || sources.length > 1 || destination.text.endsWith("/");
  return sources.map((word) => {
    const from = place(word, cwd);
    if (!intoFolder || from.dynamic) return entry("move", from, into);
    return entry("move", from, {
      path: join(into.path, basename(from.path)),
      dynamic: into.dynamic,
    });
  });
}

function chdir(word, cwd) {
  if (word.text === "-") return null;
  const target = place(word, cwd);
  if (target.dynamic) return null;
  return target.path;
}

const GIT_SUBCOMMANDS = new Map([
  ["rm", gitRemovals],
  ["mv", moves],
]);

function git(rest, cwd) {
  let here = cwd;
  let i = 0;
  while (i < rest.length && rest[i].text.startsWith("-")) {
    const flag = rest[i].text;
    if (flag === "-C" && rest[i + 1]) here = chdir(rest[i + 1], here);
    i += GIT_VALUE_FLAGS.has(flag) ? 2 : 1;
  }
  const handler = rest[i] && GIT_SUBCOMMANDS.get(rest[i].text);
  if (!handler) return { ops: [], cwd };
  return { ops: handler(rest.slice(i + 1), here), cwd };
}

function cd(rest, cwd) {
  const { operands } = parseArgs(rest);
  if (operands.length === 0) return { ops: [], cwd: homedir() };
  return { ops: [], cwd: chdir(operands[0], cwd) };
}

function shellScript(rest, cwd, depth) {
  const index = rest.findIndex((word) => SHELL_COMMAND_FLAG.test(word.text));
  const script = index === -1 ? undefined : rest[index + 1];
  if (!script || depth >= MAX_DEPTH) return { ops: [], cwd };
  return { ops: parseShell(script.text, cwd, depth + 1), cwd };
}

const keep = (handler) => (rest, cwd) => ({ ops: handler(rest, cwd), cwd });

const HANDLERS = new Map([
  ...["rm", "rmdir", "unlink", "trash"].map((name) => [name, keep(removals)]),
  ["mv", keep(moves)],
  ["git", git],
  ["cd", cd],
  ...["bash", "sh", "zsh"].map((name) => [name, shellScript]),
]);

function runCommand(words, cwd, depth) {
  const [head, ...rest] = unwrap(words);
  const handler = head && HANDLERS.get(commandName(head));
  if (!handler) return { ops: [], cwd };
  return handler(rest, cwd, depth);
}

export function parseShell(command, cwd = null, depth = 0) {
  const ops = [];
  const saved = [];
  let here = cwd;
  let words = [];

  const run = () => {
    if (words.length === 0) return;
    const result = runCommand(words, here, depth);
    ops.push(...result.ops);
    here = result.cwd;
    words = [];
  };

  for (const token of tokenize(command)) {
    if (token.kind === "word") {
      words.push(token);
      continue;
    }
    run();
    if (token.text === "(") saved.push(here);
    if (token.text === ")" && saved.length > 0) here = saved.pop();
  }
  run();
  return ops;
}
