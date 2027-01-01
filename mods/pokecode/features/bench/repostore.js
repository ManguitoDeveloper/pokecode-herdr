import * as host from "herdr";
import { creaturesIn } from "../../shared/assets/assets.js";
import { onCreatures } from "../../shared/lib/sprites/sprites.js";
import { parseObject } from "./benchmodel.js";
import { readBenchText } from "./benchsettings.js";
import {
  byNameThenRoot,
  canWrite,
  dropNestedRoots,
  loadGuardConfig,
  makeRepo,
  normalizePath,
  parseDiscovery,
  resolveRepoPaths,
  speciesFor,
} from "./repos.js";
import { READ_ONLY_ERROR, makeGit } from "./git.js";
import { Wake } from "./wake.js";
import { spaceRootOf, workRoot } from "./workroot.js";

export const SCM_DEFAULTS = {
  maxFilesPerRepo: 1000,
  debounceMs: 1500,
  idlePollMs: 60000,
  statusConcurrency: 3,
  maxWatches: 12,
  commitTimeoutMs: 600000,
  ignoredPaths: ["node_modules/", ".expo/", "ios/Pods/", "android/build/", ".git/objects/"],
};

const MAX_WAIT_FACTOR = 6;
const SHORT_OID = 7;
const DISCOVERY_CONCURRENCY = 3;
const DISCOVERY_DEPTH = "3";

function failure(error) {
  return { ok: false, error };
}

/** @public */
export function resolveStoreConfig(parsed) {
  const base = parsed && typeof parsed === "object" ? parsed : {};
  return {
    workspaceRoot: "",
    readOnlyRepos: [],
    extraRepos: [],
    repoSpecies: {},
    pokecodeDir: "mods/pokecode",
    ...base,
    scm: { ...SCM_DEFAULTS, ...(base.scm ?? {}) },
  };
}

function extraEntries(config) {
  const workspace = config.workspaceRoot;
  const usable = (config.extraRepos ?? []).filter((entry) => workspace || entry.startsWith("/"));
  return usable.map((entry) => {
    const root = entry.startsWith("/") ? entry : `${workspace}/${entry}`;
    return { root, name: root.slice(root.lastIndexOf("/") + 1) };
  });
}

export function isIgnoredPath(path, ignored) {
  return ignored.some((entry) => {
    if (path.includes(`/${entry}`)) return true;
    return entry.endsWith("/") && path.endsWith(`/${entry.slice(0, -1)}`);
  });
}

/** @public */
export function relevantPaths(paths, ignored) {
  return paths.some((path) => !isIgnoredPath(path, ignored));
}

async function mapLimit(items, limit, work) {
  const results = new Array(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

function commonKey(entry) {
  return normalizePath(entry.realCommonDir ?? entry.realRoot ?? entry.root);
}

function isMainCheckout(entry) {
  if (entry.parentRoot) return false;
  if (!entry.realRoot || !entry.realCommonDir) return true;
  return normalizePath(`${entry.realRoot}/.git`) === commonKey(entry);
}

function isAlias(entry) {
  return (
    entry.realRoot !== null &&
    entry.realRoot !== undefined &&
    normalizePath(entry.realRoot) !== normalizePath(entry.root)
  );
}

function dedupeEntries(entries) {
  const unique = new Map();
  for (const entry of entries) {
    const key = normalizePath(entry.realRoot ?? entry.root);
    const held = unique.get(key);
    if (held === undefined || (isAlias(held) && !isAlias(entry))) unique.set(key, entry);
  }
  return [...unique.values()];
}

/** @public */
export function arrangeEntries(entries) {
  const all = dedupeEntries(entries);
  const mains = all.filter(isMainCheckout).sort(byNameThenRoot);
  const mainByKey = new Map(
    mains.filter((main) => main.realRoot).map((main) => [commonKey(main), main])
  );
  const mainByRoot = new Map(mains.map((main) => [normalizePath(main.root), main]));
  const children = new Map();
  const orphans = [];
  for (const entry of all.filter((candidate) => !isMainCheckout(candidate))) {
    const parent =
      mainByRoot.get(normalizePath(entry.parentRoot ?? "")) ?? mainByKey.get(commonKey(entry));
    if (!parent) {
      orphans.push(entry);
      continue;
    }
    const key = normalizePath(parent.root);
    children.set(key, [...(children.get(key) ?? []), entry]);
  }
  const rows = [];
  const top = [...mains, ...orphans].sort(byNameThenRoot);
  for (const entry of top) {
    const isMain = mains.includes(entry);
    rows.push({ ...entry, kind: isMain ? "repo" : "worktree", parentId: null });
    const owned = (children.get(normalizePath(entry.root)) ?? []).sort(byNameThenRoot);
    for (const child of owned)
      rows.push({ ...child, kind: "worktree", parentId: normalizePath(entry.root) });
  }
  return rows;
}

export class RepoStore {
  constructor(config = null, deps = {}) {
    this.deps = deps;
    this.exec = deps.exec ?? host.exec;
    this.watchFolder = deps.watch ?? host.watchFolder;
    this.clock = deps.now ?? Date.now;
    this.config = config?.workspaceRoot ? resolveStoreConfig(config) : null;
    this.git = deps.git ?? makeGit(this.exec);
    this.items = new Map();
    this.list = [];
    this.spaceRoot = "";
    this.snapshots = new Map();
    this.loadingRoot = null;
    this.subs = new Set();
    this.watches = new Map();
    this.pending = new Set();
    this.jobs = new Map();
    this.waiting = [];
    this.active = 0;
    this.speciesIds = [];
    this.speciesReload = null;
    this.shown = false;
    this.booted = false;
    this.bootError = null;
    this.loading = null;
    this.firstLoad = new Promise((resolve) => {
      this.finishFirstLoad = resolve;
    });
    this.guardReady = null;
    this.refusal = null;
    this.sleeping = false;
    this.lastEvent = 0;
    this.firstEvent = 0;
    this.commitState = null;
    this.cx = null;
  }

  repos() {
    return this.list;
  }

  repoById(repoId) {
    return this.items.get(repoId) ?? null;
  }

  repoOf(absPath) {
    if (typeof absPath !== "string" || !absPath.startsWith("/")) return null;
    const target = normalizePath(absPath);
    let best = null;
    for (const repo of this.list) {
      if (repo.missing) continue;
      const roots = [normalizePath(repo.root), repo.realRoot ? normalizePath(repo.realRoot) : null];
      const hit = roots.some(
        (root) => root !== null && (target === root || target.startsWith(`${root}/`))
      );
      if (hit && (best === null || repo.root.length > best.root.length)) best = repo;
    }
    return best;
  }

  totals() {
    const files = this.list.flatMap((repo) => repo.files);
    const sum = (key) => files.reduce((total, file) => total + (file[key] ?? 0), 0);
    return { repos: this.list.length, files: files.length, add: sum("add"), del: sum("del") };
  }

  committing() {
    return this.commitState;
  }

  watched() {
    return [...this.watches.keys()];
  }

  subscribe(view, cx) {
    const entry = { view, cx, wake: new Wake() };
    entry.wake.start(cx);
    this.subs.add(entry);
    this.cx = cx;
    this.boot();
    const unhear = onCreatures(() => entry.wake.spawn(() => this.reloadSpecies()));
    return () => {
      unhear();
      this.subs.delete(entry);
      entry.wake.stop();
      if (this.cx !== cx) return;
      const last = [...this.subs].pop();
      this.cx = last?.cx ?? null;
    };
  }

  setRoot(root) {
    const next = spaceRootOf(root);
    if (next === this.spaceRoot) return;
    this.snapshots.set(this.spaceRoot, { items: this.items, list: this.list });
    this.spaceRoot = next;
    const kept = this.snapshots.get(next);
    this.items = kept?.items ?? new Map();
    this.list = kept?.list ?? [];
    this.syncWatches();
    this.notifyAll();
    if (this.booted) this.spawn(() => this.rescan());
  }

  async rescan() {
    try {
      await this.reload();
      this.bootError = null;
      await this.refreshIds(this.list.map((repo) => repo.id));
    } catch (error) {
      this.bootError = String(error?.message ?? error);
      this.notifyAll();
    }
  }

  visible(shown) {
    const next = shown === true;
    if (next === this.shown) return null;
    this.shown = next;
    this.syncWatches();
    if (next) this.refreshIds(this.list.map((repo) => repo.id));
    return null;
  }

  refresh(repoId) {
    if (repoId === undefined)
      return this.reload().then(() => this.refreshIds(this.list.map((repo) => repo.id)));
    return this.refreshIds([repoId]);
  }

  spawn(task) {
    if (this.deps.spawn) return this.deps.spawn(task);
    return this.cx?.spawn(task);
  }

  sleep(ms) {
    if (this.deps.sleep) return this.deps.sleep(ms);
    return this.cx.sleep(ms);
  }

  ready() {
    return this.firstLoad;
  }

  boot() {
    if (this.booted) return;
    this.booted = true;
    this.spawn(async () => {
      try {
        await this.reload();
        this.finishFirstLoad();
        await this.refreshIds(this.list.map((repo) => repo.id));
        await this.poll();
      } catch (error) {
        this.booted = false;
        this.bootError = String(error?.message ?? error);
        this.finishFirstLoad();
        this.notifyAll();
      }
    });
  }

  async poll() {
    const interval = this.config.scm.idlePollMs;
    while (this.subs.size > 0) {
      await this.sleep(interval);
      if (this.subs.size === 0) break;
      this.syncWatches();
      const watched = this.shown ? new Set(this.watches.keys()) : new Set();
      await this.refreshIds(this.list.map((repo) => repo.id).filter((id) => !watched.has(id)));
    }
    this.booted = false;
  }

  notifyAll() {
    for (const sub of [...this.subs]) {
      sub.wake.call((cx) => this.tell(sub, cx));
    }
  }

  tell(sub, cx) {
    try {
      sub.view.storeChanged?.(cx);
      cx.notify();
    } catch (error) {
      console.error(`RepoStore subscriber failed: ${error?.message ?? error}`);
    }
  }

  reloadSpecies() {
    this.speciesReload ??= this.rereadSpecies().finally(() => {
      this.speciesReload = null;
    });
    return this.speciesReload;
  }

  async rereadSpecies() {
    await this.loading?.catch(() => null);
    this.speciesIds = [];
    await this.rescan();
  }

  async ensureConfig() {
    if (this.config) return this.config;
    const text = await readBenchText(host.readTextFile, host.appHome());
    this.config = resolveStoreConfig(parseObject(text));
    return this.config;
  }

  ensureGuard() {
    if (this.guardReady === null) {
      const pending = (async () => {
        const config = await this.ensureConfig();
        const guard = await loadGuardConfig(this.exec, config);
        this.git.configure({
          maxFiles: config.scm.maxFilesPerRepo,
          commitTimeoutMs: config.scm.commitTimeoutMs,
        });
        this.git.setGuard(guard);
        this.refusal = guard.refusal ?? null;
        return guard;
      })();
      this.guardReady = pending;
      const forget = () => {
        if (this.guardReady === pending) this.guardReady = null;
      };
      pending.then((guard) => guard.protectedRoots ?? forget(), forget);
    }
    return this.guardReady;
  }

  async loadSpecies(config) {
    const base = creaturesIn(`${host.appHome()}/${config.pokecodeDir}`);
    const found = await this.exec("find", [
      base,
      "-mindepth",
      "2",
      "-maxdepth",
      "2",
      "-name",
      "icon@half.png",
      "-print0",
    ]).catch(() => null);
    if (found === null || found.code !== 0) return [];
    return found.stdout
      .split("\0")
      .filter(Boolean)
      .map((path) => path.split("/").slice(-2)[0]);
  }

  async discover(config, root) {
    if (root === "") return extraEntries(config);
    let shallowest = "1";
    if (root === config.workspaceRoot) shallowest = "2";
    const found = await this.exec("find", [
      root,
      "-mindepth",
      shallowest,
      "-maxdepth",
      DISCOVERY_DEPTH,
      "(",
      "-name",
      "node_modules",
      "-prune",
      ")",
      "-o",
      "-name",
      ".git",
      "-print0",
      "-prune",
    ]);
    if (found.code !== 0) throw new Error((found.stderr || "Could not scan the workspace").trim());
    return [...dropNestedRoots(parseDiscovery(found.stdout)), ...extraEntries(config)];
  }

  async resolveEntry(entry) {
    const paths = await resolveRepoPaths(this.exec, entry.root);
    return { ...entry, ...paths };
  }

  async listedWorktrees(mains) {
    const found = [];
    for (const main of mains) {
      if (main.missing || !main.realRoot) continue;
      const listing = await this.git.worktrees({ root: main.realRoot });
      if (!listing.ok) continue;
      for (const tree of listing.worktrees) {
        if (tree.main || tree.bare) continue;
        found.push({
          root: tree.path,
          name: tree.path.slice(tree.path.lastIndexOf("/") + 1),
          parentRoot: main.root,
          prunable: tree.prunable,
        });
      }
    }
    return found;
  }

  reload() {
    if (this.loading !== null && this.loadingRoot === this.spaceRoot) return this.loading;
    const previous = this.loading ?? Promise.resolve();
    const root = this.spaceRoot;
    const next = previous
      .catch(() => null)
      .then(() => this.doReload(root))
      .finally(() => {
        if (this.loading !== next) return;
        this.loading = null;
        this.loadingRoot = null;
      });
    this.loading = next;
    this.loadingRoot = root;
    return next;
  }

  async doReload(root) {
    const config = await this.ensureConfig();
    const guard = await this.ensureGuard();
    if (this.speciesIds.length === 0) this.speciesIds = await this.loadSpecies(config);
    const first = await mapLimit(
      await this.discover(config, workRoot(config, root)),
      DISCOVERY_CONCURRENCY,
      (entry) => this.resolveEntry(entry)
    );
    const listed = await this.listedWorktrees(first.filter((entry) => isMainCheckout(entry)));
    const second = await mapLimit(listed, DISCOVERY_CONCURRENCY, async (entry) => {
      const resolved = await this.resolveEntry(entry);
      return { ...resolved, missing: resolved.missing || entry.prunable === true };
    });
    if (root !== this.spaceRoot) return;
    this.install(arrangeEntries([...first, ...second]), config, guard);
  }

  install(arranged, config, guard) {
    const next = new Map();
    for (const entry of arranged) {
      const id = normalizePath(entry.root);
      const previous = this.items.get(id);
      const parent =
        arranged.find((candidate) => normalizePath(candidate.root) === entry.parentId) ?? entry;
      const repo = makeRepo(entry.root, {
        name: entry.name,
        kind: entry.kind,
        parentId: entry.parentId,
        missing: entry.missing === true,
        realRoot: entry.realRoot,
        realCommonDir: entry.realCommonDir,
        files: previous?.files ?? [],
        branch: previous?.branch ?? null,
        detached: previous?.detached ?? false,
        upstream: previous?.upstream ?? null,
        ahead: previous?.ahead ?? 0,
        behind: previous?.behind ?? 0,
        truncated: previous?.truncated ?? false,
        ignored: previous?.ignored ?? [],
        ignoredTruncated: previous?.ignoredTruncated ?? false,
        error: previous?.error ?? null,
      });
      repo.species = speciesFor({ name: parent.name }, config, this.speciesIds);
      repo.readOnly = !canWrite(repo, guard);
      next.set(repo.id, repo);
    }
    this.items = next;
    this.list = [...next.values()];
    this.syncWatches();
    this.notifyAll();
  }

  refreshIds(ids) {
    return Promise.all(ids.map((id) => this.enqueue(id)));
  }

  enqueue(id) {
    const existing = this.jobs.get(id);
    if (existing) {
      existing.again = true;
      return existing.promise;
    }
    const job = { again: false, promise: null, resolve: null };
    job.promise = new Promise((resolve) => {
      job.resolve = resolve;
    });
    this.jobs.set(id, job);
    this.waiting.push(id);
    this.pump();
    return job.promise;
  }

  pump() {
    const limit = this.config?.scm.statusConcurrency ?? SCM_DEFAULTS.statusConcurrency;
    while (this.active < limit && this.waiting.length > 0) {
      const id = this.waiting.shift();
      this.active += 1;
      this.runJob(id).finally(() => {
        this.active -= 1;
        this.pump();
      });
    }
  }

  async runJob(id) {
    const job = this.jobs.get(id);
    try {
      do {
        job.again = false;
        await this.statusOne(id);
      } while (job.again);
    } finally {
      this.jobs.delete(id);
      job.resolve(null);
    }
  }

  async statusOne(id) {
    const repo = this.items.get(id);
    if (!repo || repo.missing) return;
    const result = await this.git.status(repo);
    const current = this.items.get(id);
    if (!current) return;
    this.items.set(id, this.merged(current, result));
    this.list = [...this.items.values()];
    this.notifyAll();
  }

  merged(repo, result) {
    if (!result.ok)
      return {
        ...repo,
        files: [],
        truncated: false,
        ignored: [],
        ignoredTruncated: false,
        error: result.error,
      };
    const { branch } = result;
    let shown = branch.name;
    if (branch.detached) shown = branch.oid === null ? null : branch.oid.slice(0, SHORT_OID);
    return {
      ...repo,
      branch: shown,
      detached: branch.detached,
      upstream: branch.upstream,
      ahead: branch.ahead,
      behind: branch.behind,
      files: result.files,
      truncated: result.truncated,
      ignored: result.ignored,
      ignoredTruncated: result.ignoredTruncated,
      error: null,
    };
  }

  watchTargets() {
    const limit = this.config?.scm.maxWatches ?? SCM_DEFAULTS.maxWatches;
    return this.list.filter((repo) => !repo.missing).slice(0, limit);
  }

  syncWatches() {
    const wanted = new Map(this.shown ? this.watchTargets().map((repo) => [repo.id, repo]) : []);
    for (const [id, handle] of [...this.watches]) {
      if (wanted.has(id)) continue;
      this.watches.delete(id);
      handle.cancel();
    }
    for (const [id, repo] of wanted) {
      if (!this.watches.has(id)) this.follow(id, repo.realRoot ?? repo.root);
    }
  }

  follow(id, root) {
    let handle = null;
    try {
      handle = this.watchFolder(root);
    } catch {
      return;
    }
    this.watches.set(id, handle);
    this.spawn(async () => {
      let current = handle;
      const ignored = this.config.scm.ignoredPaths;
      try {
        while (this.watches.get(id) === current) {
          const paths = await current.catch(() => []);
          if (this.watches.get(id) !== current) return;
          if (paths.length === 0) {
            this.watches.delete(id);
            return;
          }
          if (relevantPaths(paths, ignored)) this.schedule(id);
          current = this.watchFolder(root);
          this.watches.set(id, current);
        }
      } catch {
        if (this.watches.get(id) === current) this.watches.delete(id);
      }
    });
  }

  schedule(id) {
    const now = this.clock();
    this.pending.add(id);
    this.lastEvent = now;
    if (this.sleeping) return;
    this.firstEvent = now;
    this.sleeping = true;
    this.spawn(() => this.settle());
  }

  async settle() {
    const debounce = this.config.scm.debounceMs;
    try {
      for (;;) {
        const now = this.clock();
        const quiet = this.lastEvent + debounce - now;
        const cap = this.firstEvent + debounce * MAX_WAIT_FACTOR - now;
        const wait = Math.min(quiet, cap);
        if (wait <= 0) break;
        await this.sleep(wait);
      }
    } finally {
      this.sleeping = false;
    }
    const ids = [...this.pending];
    this.pending.clear();
    await this.refreshIds(ids);
  }

  async withRepo(repoId, run) {
    const repo = this.items.get(repoId);
    if (!repo) return failure("Unknown repository.");
    const result = await run(repo);
    await this.refreshIds([repoId]);
    return result;
  }

  stage(repoId, paths) {
    return this.withRepo(repoId, (repo) => this.git.stage(repo, paths));
  }

  unstage(repoId, paths) {
    return this.withRepo(repoId, (repo) => this.git.unstage(repo, paths));
  }

  discard(repoId, files) {
    return this.withRepo(repoId, (repo) => this.git.discard(repo, files));
  }

  async commit(repoId, message) {
    const repo = this.items.get(repoId);
    if (!repo) return failure("Unknown repository.");
    if (repo.readOnly) return failure(this.refusal ?? READ_ONLY_ERROR);
    if (this.commitState !== null) return failure("A commit is already running.");
    this.commitState = { repoId, startedAt: this.clock(), jest: false };
    this.notifyAll();
    this.commitState = { ...this.commitState, jest: await this.git.jestRunning() };
    this.notifyAll();
    const result = await this.git.commit(repo, message);
    this.commitState = null;
    await this.refreshIds([repoId]);
    return result;
  }
}
