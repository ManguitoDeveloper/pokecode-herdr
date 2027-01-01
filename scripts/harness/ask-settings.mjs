#!/usr/bin/env node

import {
  chmodSync,
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, sep } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";

const FRAGMENT = new URL("../../hook/pokecode/ask/claude.hooks.json", import.meta.url);
const PUBLIC_DIR = "$HOME/.local/share/pokecode/hook";
const RECOMMENDED = "~/.local/share/pokecode/hook";
const ENTRY = "pokecode-ask.mjs";
const UNSAFE = /["$`\\\n]/;
const OURS =
  /^if \[ -f "((?:\$HOME)?\/[^"$`\\\n]*\/pokecode-ask\.mjs)" \]; then exec node "\1"; else cat >\/dev\/null; fi$/;
const BACKUP = ".before-pokecode-ask";
const FLAG = "--allow-project-dir";
const USAGE = `usage: ask-settings.mjs show|add <settings>|remove <settings> [--hooks-dir <dir>] [${FLAG}]`;

const stop = (message) => {
  process.stderr.write(`Blocked: ${message}\n`);
  process.exit(1);
};

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const checkFolder = (dir) => {
  if (dir === undefined) return;
  if (UNSAFE.test(dir)) stop("the hooks folder has a character a shell would rewrite");
  if (!isAbsolute(dir) || dir.split(sep).includes(".."))
    stop("the hooks folder must be an absolute path without ..");
};

const realOf = (path) => (existsSync(path) ? realpathSync(path) : path);

const upFrom = (path) => (dirname(path) === path ? [path] : [path, ...upFrom(dirname(path))]);

const inWorkTree = (path) => upFrom(path).some((at) => existsSync(join(at, ".git")));

const inProjectClaude = (path) => {
  const homes = [homedir(), realOf(homedir())];
  return upFrom(path).some((at) => at.endsWith(`${sep}.claude`) && !homes.includes(dirname(at)));
};

const riskOf = (dir) => {
  const places = [dir, realOf(dir), dirname(realOf(join(dir, ENTRY)))];
  if (places.some(inProjectClaude)) return "a project's .claude folder";
  return places.some(inWorkTree) ? "a git work tree" : null;
};

const warningFor = (dir) => {
  const risk = riskOf(dir);
  if (!risk) return null;
  return [
    `Warning: ${dir} is inside ${risk}, so every Claude session would run a file a project can change.`,
    `Recommended folder: ${RECOMMENDED}`,
  ].join("\n");
};

const fragment = (dir) => {
  const { hooks } = JSON.parse(readFileSync(FRAGMENT, "utf8"));
  if (dir === undefined) return hooks;
  for (const group of Object.values(hooks).flat())
    for (const hook of group.hooks) hook.command = hook.command.replaceAll(PUBLIC_DIR, () => dir);
  return hooks;
};

const isOurs = (hook) => hook.type === "command" && OURS.test(String(hook.command));

const cleared = (group) => {
  if (!group.hooks?.some(isOurs)) return [group];
  const rest = group.hooks.filter((hook) => !isOurs(hook));
  return rest.length > 0 ? [{ ...group, hooks: rest }] : [];
};

const without = (hooks) =>
  Object.fromEntries(
    Object.entries(hooks)
      .map(([event, groups]) => [event, groups, groups.flatMap(cleared)])
      .filter(([, before, after]) => after.length > 0 || before.length === 0)
      .map(([event, , after]) => [event, after])
  );

const withOurs = (hooks, added) => {
  const all = without(hooks);
  for (const [event, groups] of Object.entries(added))
    all[event] = [...(all[event] ?? []), ...groups];
  return all;
};

const isGroup = (group) =>
  isRecord(group) &&
  (group.hooks === undefined || (Array.isArray(group.hooks) && group.hooks.every(isRecord)));

const usable = (settings) => {
  if (!isRecord(settings)) return false;
  const { hooks = {} } = settings;
  return (
    isRecord(hooks) &&
    Object.values(hooks).every((groups) => Array.isArray(groups) && groups.every(isGroup))
  );
};

const parse = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return stop(`${path} is not JSON, nothing changed`);
  }
};

const read = (path) => {
  if (!existsSync(path)) {
    if (lstatSync(path, { throwIfNoEntry: false }))
      stop(`${path} is a link to a file that is not there, nothing changed`);
    return {};
  }
  const settings = parse(path);
  if (!usable(settings)) stop(`${path} is not shaped like Claude settings, nothing changed`);
  return settings;
};

const keepBackup = (path, target) => {
  const backup = `${path}${BACKUP}`;
  const found = lstatSync(backup, { throwIfNoEntry: false });
  if (!found) writeFileSync(backup, readFileSync(target), { flag: "wx", mode: 0o600 });
  if (found?.isFile()) chmodSync(backup, 0o600);
};

const write = (path, settings) => {
  const found = existsSync(path);
  const target = realOf(path);
  const mode = found ? statSync(target).mode & 0o777 : 0o600;
  if ((mode & 0o200) === 0) stop(`${path} is read-only, nothing changed`);
  if (found) keepBackup(path, target);
  const temp = `${target}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(settings, null, 2)}\n`, { flag: "wx", mode });
  chmodSync(temp, mode);
  renameSync(temp, target);
};

const edit = (path, change) => {
  if (!path) stop(USAGE);
  const { hooks = {}, ...rest } = read(path);
  const next = change(hooks);
  if (isDeepStrictEqual(next, hooks)) return;
  write(path, Object.keys(next).length > 0 ? { ...rest, hooks: next } : rest);
};

const show = (dir, allowed) => {
  const script = realpathSync(process.argv[1]);
  const warning = dir === undefined ? null : warningFor(dir);
  const flag = warning && allowed ? ` ${FLAG}` : "";
  process.stdout.write(
    [
      "Question hook: add these entries to your own Claude settings (nothing was written).",
      ...(warning ? [warning, `"add" refuses this folder without ${FLAG}.`] : []),
      JSON.stringify({ hooks: fragment(dir) }, null, 2),
      `Add:    node "${script}" add <settings.json>${dir ? ` --hooks-dir "${dir}"` : ""}${flag}`,
      `Remove: node "${script}" remove <settings.json>   (also after a rollback)`,
      "",
    ].join("\n")
  );
};

const add = (path, dir, allowed) => {
  const at = dir ?? join(homedir(), ".local", "share", "pokecode", "hook");
  if (!existsSync(join(at, ENTRY))) stop(`no ${ENTRY} in ${at}`);
  const warning = warningFor(at);
  if (warning && !allowed)
    stop(`nothing changed.\n${warning}\nTo use this folder anyway, add ${FLAG}.`);
  if (warning) process.stderr.write(`${warning}\n`);
  edit(path, (mine) => withOurs(mine, fragment(dir)));
};

const remove = (path) => {
  edit(path, without);
  const backup = `${path}${BACKUP}`;
  if (existsSync(backup))
    process.stdout.write(
      `The backup ${backup} stays. It holds the same keys as your settings; delete it when you no longer need it.\n`
    );
};

const RUN_BY_COMMAND = {
  show: (path, dir, allowed) => show(dir, allowed),
  add,
  remove,
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "hooks-dir": { type: "string" }, "allow-project-dir": { type: "boolean" } },
});
const [command, path] = positionals;
if (!Object.hasOwn(RUN_BY_COMMAND, command)) stop(USAGE);
checkFolder(values["hooks-dir"]);
RUN_BY_COMMAND[command](path, values["hooks-dir"], values["allow-project-dir"]);
