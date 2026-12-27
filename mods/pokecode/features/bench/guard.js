import { HIDDEN_NAME_NOTICE, isMentionable } from "../../shared/utils/file-names.js";
import { basename } from "./benchmodel.js";

const REALPATH_BIN = "/bin/realpath";
const STAT_BIN = "/usr/bin/stat";
/** @public */
export const XATTR_BIN = "/usr/bin/xattr";
const CHECK_TIMEOUT_MS = 5000;
export const SHOWN_NOTICE = "That item was shown in Finder instead of opened.";
/** @public */
export const LINKED_NOTICE = "That file is linked elsewhere, so it was not attached.";

/** @public */
export const TEXT_APP = "com.apple.TextEdit";
/** @public */
export const PREVIEW_APP = "com.apple.Preview";
/** @public */
export const MEDIA_APP = "com.apple.QuickTimePlayerX";

const APP_EXTENSIONS = [
  [TEXT_APP, ["md", "markdown", "txt", "text", "json", "yaml", "yml", "csv", "tsv", "log"]],
  [PREVIEW_APP, ["png", "jpg", "jpeg", "gif", "webp", "heic", "tiff"]],
  [MEDIA_APP, ["mp3", "mp4", "mov"]],
];
const APP_BY_EXTENSION = Object.freeze(
  Object.fromEntries(
    APP_EXTENSIONS.flatMap(([app, list]) => list.map((extension) => [extension, app]))
  )
);

const PINNED = {
  open: (app) => app !== undefined,
  preview: (app) => app === PREVIEW_APP,
};
const FILE_KINDS = new Set(["file", "folder", "image"]);
const STAT_LINE = /^(.+) (\d+) (\d+)$/;
const RISKY_XATTRS = new Set(["com.apple.LaunchServices.OpenWith", "com.apple.ResourceFork"]);
const FINDER_INFO = "com.apple.FinderInfo";
const FLAGS_BYTE = 8;
const ALIAS_FLAG = 0x80;
const BUNDLE_FLAG = 0x20;
const HEX_BYTE = /^[0-9a-fA-F]{2}$/;

function trimSlashes(path) {
  if (path.length > 1) return path.replace(/\/+$/, "");
  return path;
}

/** @public */
export function extensionOf(path) {
  const name = basename(trimSlashes(path));
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot + 1).toLowerCase();
}

export function refusedNotice(notices) {
  if (notices.length === 0) return null;
  if (notices.length === 1) return notices[0];
  return `${notices[0]} ${notices.length - 1} more were not attached either.`;
}

/** @public */
export function parseStat(stdout) {
  const found = STAT_LINE.exec(String(stdout).trim());
  if (found === null) return null;
  return {
    type: found[1],
    mode: Number.parseInt(found[2], 8),
    links: Number.parseInt(found[3], 10),
  };
}

export function parseHexBytes(stdout) {
  const tokens = String(stdout)
    .split(/\s+/)
    .filter((token) => token !== "");
  if (!tokens.every((token) => HEX_BYTE.test(token))) return null;
  return tokens.map((token) => Number.parseInt(token, 16));
}

/** @public */
export function finderFlagsRisky(bytes) {
  if (bytes === null || bytes.length <= FLAGS_BYTE) return true;
  return (bytes[FLAGS_BYTE] & (ALIAS_FLAG | BUNDLE_FLAG)) !== 0;
}

/** @public */
export function pinnedApp(mode, path) {
  const app = APP_BY_EXTENSION[extensionOf(path)];
  if (PINNED[mode](app)) return app;
  return null;
}

export function createGuard({ exec }) {
  async function run(command, args) {
    try {
      const result = await exec(command, args, { timeout: CHECK_TIMEOUT_MS });
      if (result.code !== 0) return null;
      return result.stdout;
    } catch {
      return null;
    }
  }

  async function realOf(path) {
    const out = await run(REALPATH_BIN, ["--", path]);
    if (out === null) return null;
    const real = out.replace(/\n$/, "");
    if (!real.startsWith("/")) return null;
    return real;
  }

  async function statOf(path) {
    const out = await run(STAT_BIN, ["-f", "%HT %Lp %l", "--", path]);
    if (out === null) return null;
    return parseStat(out);
  }

  async function xattrRisky(real) {
    const listed = await run(XATTR_BIN, ["--", real]);
    if (listed === null) return true;
    const names = listed
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "");
    if (names.some((name) => RISKY_XATTRS.has(name))) return true;
    if (!names.includes(FINDER_INFO)) return false;
    const info = await run(XATTR_BIN, ["-px", FINDER_INFO, "--", real]);
    if (info === null) return true;
    return finderFlagsRisky(parseHexBytes(info));
  }

  function session() {
    const reals = new Map();
    const stats = new Map();
    const cached = (map, path, load) => {
      if (!map.has(path)) map.set(path, load(path));
      return map.get(path);
    };
    return {
      real: (path) => cached(reals, path, realOf),
      stat: (path) => cached(stats, path, statOf),
    };
  }

  async function confine(path, tools) {
    const clean = trimSlashes(path);
    const real = await tools.real(clean);
    if (real === null) return { ok: false, reason: "missing" };
    if (real !== clean) return { ok: false, reason: "link" };
    return { ok: true, real };
  }

  async function launchTarget(ref, tools, mode) {
    if (ref.kind === "folder") return null;
    const checked = await confine(ref.path, tools);
    if (!checked.ok) return null;
    const info = await tools.stat(checked.real);
    if (info === null || info.type !== "Regular File" || info.links !== 1) return null;
    const app = pinnedApp(mode, checked.real);
    if (app === null) return null;
    if (await xattrRisky(checked.real)) return null;
    return { app, path: checked.real };
  }

  async function attachVerdict(ref, tools) {
    const missing = {
      ok: false,
      reason: "missing",
      notice: `${ref.name} could not be found, so it was not attached.`,
    };
    if (!isMentionable(ref.path))
      return { ok: false, reason: "hidden", notice: HIDDEN_NAME_NOTICE };
    const checked = await confine(ref.path, tools);
    if (!checked.ok && checked.reason === "missing") return missing;
    if (!checked.ok)
      return {
        ok: false,
        reason: "link",
        notice: `${ref.name} goes through a link, so it was not attached.`,
      };
    if (ref.kind === "folder") return { ok: true };
    const info = await tools.stat(checked.real);
    if (info === null) return missing;
    if (info.type === "Regular File" && info.links > 1)
      return { ok: false, reason: "linked", notice: LINKED_NOTICE };
    return { ok: true };
  }

  return {
    async attachable(refs) {
      const tools = session();
      const allowed = [];
      const notices = [];
      const refused = [];
      const verdicts = await Promise.all(
        refs.map((ref) => {
          if (!FILE_KINDS.has(ref.kind)) return { ok: true };
          return attachVerdict(ref, tools);
        })
      );
      refs.forEach((ref, at) => {
        if (verdicts[at].ok) allowed.push(ref);
        if (verdicts[at].ok) return;
        notices.push(verdicts[at].notice);
        refused.push({ ref, reason: verdicts[at].reason, notice: verdicts[at].notice });
      });
      return { allowed, notices, refused };
    },

    async launchable(mode, refs) {
      const tools = session();
      const targets = await Promise.all(refs.map((ref) => launchTarget(ref, tools, mode)));
      const launches = [];
      const reveal = [];
      refs.forEach((ref, at) => {
        const target = targets[at];
        if (target === null) {
          reveal.push(ref.path);
          return;
        }
        const group = launches.find((entry) => entry.app === target.app);
        if (group === undefined) launches.push({ app: target.app, paths: [target.path] });
        if (group !== undefined) group.paths.push(target.path);
      });
      return { launches, reveal };
    },
  };
}
