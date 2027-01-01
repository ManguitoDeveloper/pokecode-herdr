import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { buildUserMessage, prunePaste } from "./attach.mjs";
import { bangContext, runBang } from "./bang.mjs";
import { pageChats } from "./chatlist.mjs";
import { sessionEnv } from "./env.mjs";
import { DEFAULT_HARNESS } from "./harness-id.mjs";
import { fit, fitRows } from "./fit.mjs";
import { createFrames } from "./frames.mjs";
import { createHeld } from "./held.mjs";
import { createJournal, journalFile } from "./journal.mjs";
import { createOpLog } from "./oplog.mjs";
import { antigravityRoot } from "./harnesses/antigravity.mjs";
import { findAgy } from "./harnesses/antigravity-usage.mjs";
import { createReaders, harnessList, readerOf, unknownNotice } from "./harnesses/index.mjs";
import { loadHistory, projectDir, projectsRoot } from "./history.mjs";
import { createLifecycle } from "./lifecycle.mjs";
import { ID_VERSION, accountId, createLimits, loadAccountKey } from "./limits.mjs";
import { createNormalizer } from "./normalize.mjs";
import { createOnce } from "./once.mjs";
import { createPrompts } from "./prompts.mjs";
import { createQuotas } from "./quotas.mjs";
import { createRunning } from "./running.mjs";
import { ERROR_CODES } from "./protocol.mjs";
import { OpError, createHub, listenTcp } from "./server.mjs";
import { createSessions } from "./session.mjs";
import { DAEMON_ID, FILES, inboxDir as defaultInboxDir, newToken } from "./state.mjs";
import { startSegmentsTransport } from "./segments.mjs";
import { createTails } from "./tail.mjs";
import { createTrust } from "./trust.mjs";
import { createUsage } from "./usage.mjs";
import { startWebSocketTransport } from "./wsserver.mjs";

const ACCOUNT_FILE = "account.json";
const PASTE_DIR = "paste";
const PROMPTS_FILE = "prompts.jsonl";
const WIRE_DIR = "wire";
const LIVE_FLAGS = ["running", "open", "live"];
const SENT_MEMORY = 200;
const SUBSCRIPTION_SOURCE = "none";
const UNKNOWN_ACCOUNT = Object.freeze({ source: "unknown", subscription: null, id: null });

const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const OWN_PROMPTS = "pokecode";

function promptSources(sources, readers) {
  if (sources === undefined) return [OWN_PROMPTS];
  if (!sources.every((name) => name === OWN_PROMPTS || readers.get(name)?.readPrompts))
    throw new OpError("bad_args", "bad sources");
  return sources;
}

const errorText = (error) => (error instanceof Error ? error.message : String(error));

/** @param {Error & { code?: string, reason?: string, details?: object }} error */
function asOpError(error) {
  if (error instanceof OpError) return error;
  if (error instanceof Error && ERROR_CODES.includes(error.code))
    return new OpError(error.code, error.message, error.reason, error.details);
  return error;
}

const guarded = (handler) => async (context) => {
  try {
    return await handler(context);
  } catch (error) {
    throw asOpError(error);
  }
};

function keySource(info) {
  const given = info.apiKeySource ?? info.tokenSource;
  if (typeof given === "string") return given;
  if (info.apiProvider === "firstParty") return SUBSCRIPTION_SOURCE;
  return UNKNOWN_ACCOUNT.source;
}

export function accountOf(info, key) {
  if (!plain(info)) return UNKNOWN_ACCOUNT;
  return {
    source: keySource(info),
    subscription: info.subscriptionType ?? null,
    id: accountId(info, key),
  };
}

function cachedAccount(cached) {
  if (!plain(cached)) return UNKNOWN_ACCOUNT;
  const { idv, ...rest } = cached;
  return { ...UNKNOWN_ACCOUNT, ...rest, id: idv === ID_VERSION ? (rest.id ?? null) : null };
}

function visibleContent(text, content) {
  const images = Array.isArray(content) ? content.filter((block) => block.type === "image") : [];
  if (images.length === 0) return text;
  return [...images, { type: "text", text }];
}

function withContext(prefix, content) {
  if (prefix === "") return content;
  if (typeof content === "string") return `${prefix}\n${content}`;
  return [{ type: "text", text: prefix }, ...content];
}

function ordered(list) {
  return [...list].sort((a, b) => b.updated - a.updated);
}

/** @param {{ log?: (...args: any[]) => any, [key: string]: any }} options */
export async function createDaemon({
  state,
  sdk = null,
  token = newToken(),
  env = process.env,
  versions = { sdk: "unknown", claude: "unknown" },
  inbox = defaultInboxDir(),
  projects = projectsRoot(),
  claudeHistory = join(dirname(projects), "history.jsonl"),
  runningDir = join(dirname(projects), "sessions"),
  runningOptions = {},
  antigravityBrain = antigravityRoot(),
  agyPath,
  ports = { tcp: 0, ws: 0 },
  warmAccount = true,
  accountKey = null,
  trust = null,
  tap = null,
  probeCwd = homedir(),
  sessionOptions = {},
  usageOptions = {},
  usageSourceOptions = {},
  clock = Date.now,
  lifecycleOptions = {},
  heldOptions = {},
  log = () => {},
  journal = createJournal({ file: journalFile(state.dir) }),
  exclusive = false,
}) {
  await state.ensure();
  const config = await state.loadConfig();
  let hub = null;
  const lifecycle = createLifecycle({
    state,
    idleMs: config.idleExitMin * 60_000,
    clientCount: () => hub?.count() ?? 0,
    log,
    ...lifecycleOptions,
  });
  if (exclusive) await lifecycle.acquire();
  const store = await state.loadChats();
  const records = store.chats;
  const oplog = createOpLog({ journal, records });
  const noteLostTurns = oplog.interrupted();
  const pasteDir = state.pathOf(PASTE_DIR);
  const wireDir = join(state.dir, WIRE_DIR);
  const agy =
    agyPath === undefined
      ? findAgy({ configured: config.agyPath, path: env.PATH, home: env.HOME })
      : agyPath;
  const readers = createReaders({
    projects,
    claudeHistory,
    antigravityBrain,
    agyPath: agy,
    env,
    now: clock,
  });
  const prompts = createPrompts({ file: state.pathOf(PROMPTS_FILE), readers });
  const normalizers = new Map();
  const attachments = new Map();
  const stashed = new Map();
  const queueRows = new Map();
  const bangs = new Map();
  const sentIds = new Set();
  const links = new WeakMap();
  const cached = await state.readJson(ACCOUNT_FILE);
  const idKey = accountKey ?? loadAccountKey(state.dir);
  let account = cachedAccount(cached);

  const publish = (event) => {
    const fitted = fit(event);
    if (fitted !== null) hub.publish(fitted);
  };

  const deliver = (conn, event) => {
    const fitted = fit(event);
    if (fitted !== null) conn.send(fitted);
  };

  const report = (error) => {
    oplog.event("internal", "unknown");
    log(errorText(error));
  };

  const held = createHeld({ record: oplog.held, ...heldOptions });

  const frames = createFrames({ frameMs: config.frameMs, emit: publish });

  const normalizerOf = (chat) => {
    if (!normalizers.has(chat))
      normalizers.set(
        chat,
        createNormalizer({ onUnknown: (kind) => publish(unknownNotice(chat, kind)) })
      );
    return normalizers.get(chat);
  };

  const pushItems = (chat, events) => {
    for (const event of events) frames.push(chat, event);
  };

  const limits = createLimits({
    file: state.pathOf(FILES.limits),
    now: clock,
    onChange: (next) => publish({ ev: "limits", ...next }),
  });
  limits.setAccount(account.id);

  const sessions = createSessions({
    sdk,
    chats: records,
    config,
    save: (chats) => state.saveChats({ v: 1, chats }).catch(report),
    baseEnv: env,
    trust: trust ?? createTrust({ folders: config.trustedFolders }),
    occupant: createRunning({ dir: runningDir, ...runningOptions }),
    ...sessionOptions,
  });
  const once = createOnce({ delivered: sessions.delivered });

  const usage = createUsage({
    stateDir: state.dir,
    root: projects,
    days: config.usageDays,
    scanEveryMs: config.usageScanEveryS * 1000,
    chats: () => Object.entries(records).map(([chat, rec]) => ({ chat, sessions: rec.sessions })),
    emit: publish,
    onError: report,
    ...usageOptions,
  });

  const usageSource = readerOf(readers).createQuotaSource({
    getSdk: sdk ? () => Promise.resolve(sdk) : undefined,
    env,
    cwd: probeCwd,
    claudePath: config.claudePath ?? null,
    now: clock,
    accountKey: idKey,
    onAccount: (info) => onAccount(info),
    onEntry: ({ account: id, entry }) => limits.applyUsage(entry, id),
    onError: report,
    ...usageSourceOptions,
  });

  const quotas = createQuotas({
    readers,
    options: { env, now: clock, onError: report },
    stateFile: state.pathOf,
    publish,
    deliver,
    hub: () => hub,
  });

  const tails = createTails({
    emit: publish,
    readers,
    maxTails: config.maxTails,
    turns: config.turns,
  });

  function takeAttachment(chat, text) {
    const list = attachments.get(chat) ?? [];
    const index = list.findIndex((entry) => entry.text === text);
    if (index < 0) return { files: [] };
    return list.splice(index, 1)[0];
  }

  function onSent({ chat, id, text, content, at }) {
    sentIds.add(id);
    if (sentIds.size > SENT_MEMORY) sentIds.delete(sentIds.values().next().value);
    const { files } = takeAttachment(chat, text);
    const line = {
      type: "user",
      uuid: id,
      timestamp: new Date(at).toISOString(),
      message: { role: "user", content: visibleContent(text, content) },
    };
    for (const event of normalizerOf(chat).push(line)) {
      if (event.ev === "item" && event.item.type === "user")
        frames.push(chat, { ...event, item: { ...event.item, files } });
      else frames.push(chat, event);
    }
  }

  const queueList = (chat) => [...(queueRows.get(chat)?.values() ?? [])];

  const sendQueue = (conn, chat) => deliver(conn, { ev: "queue", chat, queued: queueList(chat) });

  function onQueue({ chat, queued }) {
    const known = queueRows.get(chat) ?? new Map();
    const current = new Map(queued.map((row) => [row.id, row]));
    queueRows.set(chat, current);
    pushItems(
      chat,
      queued.filter((row) => !known.has(row.id)).map((item) => ({ ev: "item", item }))
    );
    for (const conn of hub.watchers(chat)) sendQueue(conn, chat);
    const gone = [...known.keys()].filter((id) => !current.has(id));
    if (gone.length === 0) return;
    queueMicrotask(() => {
      const removed = gone.filter((id) => !sentIds.has(id));
      pushItems(
        chat,
        removed.map((id) => ({ ev: "patch", id, fields: { removed: true } }))
      );
    });
  }

  function onMessage({ chat, msg }) {
    tap?.({ chat, msg });
    if (msg.type === "rate_limit_event") limits.apply(msg);
    if (msg.type === "prompt_suggestion" && typeof msg.suggestion === "string")
      publish({ ev: "suggest", chat, text: msg.suggestion });
    if (msg.type === "system" && msg.subtype === "init" && typeof msg.apiKeySource === "string")
      setAccount({ ...account, source: msg.apiKeySource });
    pushItems(chat, normalizerOf(chat).push(msg));
  }

  function switchedTo(next) {
    limits.setAccount(next.id);
    publish({ ev: "account", account: next });
    const entry = limits.current();
    if (entry !== null) publish({ ev: "limits", ...entry });
    usageSource.refresh();
  }

  function setAccount(given) {
    const next = { ...given, id: given.id ?? account.id };
    if (
      next.source === account.source &&
      next.subscription === account.subscription &&
      next.id === account.id
    )
      return;
    const switched = next.id !== account.id;
    account = next;
    state.writeJson(ACCOUNT_FILE, { ...next, idv: ID_VERSION }).catch(report);
    if (switched) switchedTo(next);
  }

  function onAccount(info) {
    tap?.({ chat: null, msg: { type: "account", info } });
    setAccount(accountOf(info, idKey));
  }

  const wiring = {
    status: (status) => publish({ ev: "status", ...status }),
    message: onMessage,
    sent: onSent,
    queue: onQueue,
    ask: ({ chat, ask }) => publish({ ev: "ask", chat, ask }),
    asked: ({ chat, id }) => publish({ ev: "asked", chat, id }),
    notice: (notice) => {
      oplog.notice(notice);
      publish({ ev: "notice", ...notice });
    },
    result: () => {
      usage.afterResult();
      usageSource.refresh();
    },
    account: onAccount,
    dropped: ({ chat, client }) => once.forget(chat, client),
  };
  for (const [name, listener] of Object.entries(wiring)) sessions.events.on(name, listener);

  async function pageOf(chat, options) {
    const { cwd, session } = sessions.status(chat);
    try {
      return await loadHistory(join(projectDir(cwd, projects), `${session}.jsonl`), options);
    } catch (error) {
      if (error.code === "ENOENT") return { items: [], more: false };
      throw error;
    }
  }

  const liveItems = (chat) =>
    (normalizers.get(chat)?.items() ?? []).filter((item) =>
      LIVE_FLAGS.some((flag) => item[flag] === true)
    );

  function replay(conn, chat, loaded) {
    frames.flush(chat);
    const known = new Set(loaded.items.map((item) => item.id));
    deliver(conn, { ev: "snapshot", chat, items: loaded.items, more: loaded.more });
    for (const item of liveItems(chat)) {
      if (!known.has(item.id)) deliver(conn, { ev: "item", chat, item });
    }
  }

  async function watchChat({ msg, conn }) {
    usageSource.refresh();
    const loaded = await pageOf(msg.chat, { turns: msg.turns ?? config.turns });
    setImmediate(() => {
      replay(conn, msg.chat, loaded);
      if (queueList(msg.chat).length > 0) sendQueue(conn, msg.chat);
    });
    return {};
  }

  async function moreOf({ msg, conn }) {
    if (tails.has(msg.chat)) {
      await tails.more({ key: msg.chat, before: msg.before, turns: msg.turns });
      return {};
    }
    const loaded = await pageOf(msg.chat, { before: msg.before, turns: msg.turns });
    setImmediate(() =>
      deliver(conn, { ev: "page", chat: msg.chat, items: loaded.items, more: loaded.more })
    );
    return {};
  }

  async function historyOf({ msg }) {
    const reader = readerOf(readers, msg.harness);
    const sessions = await reader.listSessions({ cwd: msg.cwd, project: msg.project });
    if (reader.id === DEFAULT_HARNESS) return { sessions };
    return { harness: reader.id, scoped: false, sessions };
  }

  async function modelsOf({ msg }) {
    const reader = readerOf(readers, msg.harness);
    if (reader.id === DEFAULT_HARNESS) return sessions.models(msg);
    return { harness: reader.id, models: await reader.listModels() };
  }

  async function startTail({ msg }) {
    usageSource.refresh();
    let accept = null;
    const accepted = new Promise((resolve) => {
      accept = resolve;
    });
    const { key, path, kind, cwd, turns, harness } = msg;
    const running = tails.tail({ key, path, kind, cwd, turns, harness }, accept);
    running.catch(report);
    await Promise.race([accepted, running]);
    return {};
  }

  function releaseTail(key) {
    if (hub.tailers(key).length === 0) tails.untail(key);
  }

  async function stopTail({ msg }) {
    releaseTail(msg.key);
    return {};
  }

  const recordPrompt = (cwd, text) => prompts.add({ cwd, text }).catch(report);

  function takeStash(chat) {
    const parts = stashed.get(chat) ?? [];
    stashed.delete(chat);
    return parts;
  }

  async function takeMessage(msg) {
    const { cwd } = sessions.available(msg.chat);
    const built = await buildUserMessage({
      text: msg.text,
      images: msg.images,
      files: msg.files,
      cwd,
      workDir: pasteDir,
    });
    const parts = takeStash(msg.chat);
    const entry = { text: built.text, files: built.files };
    attachments.set(msg.chat, [...(attachments.get(msg.chat) ?? []), entry]);
    const putBack = () => {
      attachments.set(
        msg.chat,
        (attachments.get(msg.chat) ?? []).filter((known) => known !== entry)
      );
      stashed.set(msg.chat, [...parts, ...(stashed.get(msg.chat) ?? [])]);
    };
    try {
      const reply = await sessions.send(msg.chat, {
        text: built.text,
        content: withContext(parts.join("\n"), built.message.message.content),
        client: msg.id,
      });
      if (reply.dropped) putBack();
      recordPrompt(cwd, msg.text);
      return reply;
    } catch (error) {
      putBack();
      throw error;
    }
  }

  const sendMessage = ({ msg }) => once.run(msg.chat, msg.id, () => takeMessage(msg));

  function afterBang(chat, result) {
    const message = bangContext(result);
    if (sessions.inject(chat, message)) return;
    stashed.set(chat, [...(stashed.get(chat) ?? []), message.message.content]);
  }

  async function runBash({ msg }) {
    const { cwd } = sessions.available(msg.chat);
    if (msg.command.trim() === "") throw new OpError("bad_args", "empty command");
    const id = randomUUID();
    const controller = new AbortController();
    bangs.set(id, { chat: msg.chat, controller });
    runBang({
      id,
      command: msg.command,
      cwd,
      env: sessionEnv(msg.chat, { base: env, phonePing: false }),
      signal: controller.signal,
      onItem: (item) => frames.push(msg.chat, { ev: "item", item }),
      onPatch: (patchId, fields) => frames.push(msg.chat, { ev: "patch", id: patchId, fields }),
    })
      .then((result) => afterBang(msg.chat, result))
      .catch(report)
      .finally(() => bangs.delete(id));
    recordPrompt(cwd, `!${msg.command}`);
    return { id };
  }

  async function interrupt({ msg }) {
    for (const bang of bangs.values()) {
      if (bang.chat === msg.chat) bang.controller.abort();
    }
    return sessions.interrupt(msg.chat);
  }

  async function closeChat({ msg }) {
    const reply = await sessions.close(msg.chat);
    for (const map of [normalizers, attachments, stashed, queueRows]) map.delete(msg.chat);
    return reply;
  }

  const pageViewers = new WeakSet();

  function followUsage() {
    const watchers = hub.usageWatchers();
    const watched = watchers.length > 0;
    usage.watch(watched, { page: watchers.some((conn) => pageViewers.has(conn)) });
    usageSource.watch(watched);
    quotas.follow();
    return {};
  }

  function watchUsage({ msg, conn }) {
    if ((msg.harness ?? DEFAULT_HARNESS) !== DEFAULT_HARNESS) return quotas.watch({ msg, conn });
    pageViewers.delete(conn);
    if (msg.page === true) pageViewers.add(conn);
    return followUsage();
  }

  function usageReply() {
    usageSource.refresh();
    return { limits: limits.current(), ...usage.snapshot() };
  }

  const listed = (from) => pageChats(ordered(sessions.list()), { from });

  function helloList() {
    const { chats, moreChats, next } = listed();
    return { chats, ...(moreChats && { moreChats, next }) };
  }

  /** @type {(reason?: string) => void} */
  let shutdownRequest = () => {};

  const handlers = Object.fromEntries(
    Object.entries({
      list: async ({ msg }) => listed(msg.from),
      open: async ({ msg }) => sessions.reopen(msg),
      bind: async ({ msg }) => sessions.bind(msg.chat, msg),
      watch: watchChat,
      more: moreOf,
      send: sendMessage,
      bash: runBash,
      interrupt,
      dequeue: async ({ msg }) => sessions.dequeue(msg.chat, msg.id),
      answer: async ({ msg, conn }) => held.answer(conn, msg) ?? sessions.answer(msg.chat, msg),
      hold: async ({ msg, conn }) => held.take(conn, msg),
      presence: async ({ msg, conn }) => held.presence(conn, msg),
      withdraw: async ({ msg }) => held.withdraw(msg),
      model: async ({ msg }) => sessions.model(msg.chat, msg.model),
      effort: async ({ msg }) => sessions.effort(msg.chat, msg.level),
      mode: async ({ msg }) => sessions.mode(msg.chat, msg.mode),
      commands: async ({ msg }) => fitRows(await sessions.commands(msg), "commands", "description"),
      models: async (context) => fitRows(await modelsOf(context), "models", "description"),
      history: historyOf,
      prompts: async ({ msg }) => ({
        prompts: await prompts.list(msg.cwd, undefined, promptSources(msg.sources, readers)),
      }),
      rename: async ({ msg }) => sessions.rename(msg.chat, msg.title),
      pin: async ({ msg }) => sessions.pin(msg.chat, msg.pinned),
      seen: async ({ msg }) => sessions.seen(msg.chat),
      close: closeChat,
      release: async ({ msg }) => sessions.release(msg.chat),
      context: async ({ msg }) => sessions.context(msg.chat),
      tail: startTail,
      untail: stopTail,
      usage: async () => usageReply(),
      watchUsage: async (context) => watchUsage(context),
      shutdown: async () => {
        setImmediate(() => shutdownRequest("shutdown op"));
        return {};
      },
    }).map(([name, handler]) => [name, guarded(handler)])
  );

  hub = createHub({
    token,
    hello: () => ({
      daemon: DAEMON_ID,
      sdk: versions.sdk,
      claude: versions.claude,
      account,
      ...helloList(),
      limits: limits.current(),
      harnesses: harnessList(readers),
    }),
    handlers,
    onOp: oplog.op,
    onHello: (conn) => {
      for (const { chat, ask } of sessions.pendingAsks()) deliver(conn, { ev: "ask", chat, ask });
    },
    onDisconnect: (conn) => {
      held.drop(conn);
      for (const key of conn.tails) releaseTail(key);
      followUsage();
    },
  });

  shutdownRequest = (reason) => lifecycle.shutdown(reason);
  lifecycle.addBusy(() => sessions.busy());
  lifecycle.addBusy(() => usage.busy());
  lifecycle.addBusy(() => usageSource.busy());
  lifecycle.addBusy(() => quotas.busy());
  lifecycle.addBusy(() => bangs.size > 0);

  const linkTo = () => ({
    onConnect: (client, hello) => {
      links.set(client, hub.admit(client, hello, { transport: client.transport }));
    },
    onMessage: (client, message) => links.get(client)?.receive(message),
    onClose: (client) => links.get(client)?.close(),
  });

  async function start() {
    await prunePaste(pasteDir).catch(report);
    const tcp = await listenTcp(hub, { port: ports.tcp });
    const ws = await startWebSocketTransport({ token, port: ports.ws, ...linkTo() });
    const files = startSegmentsTransport({ token, wireDir, inboxDir: inbox, ...linkTo() });
    lifecycle.onShutdown(() => oplog.event("stop"));
    lifecycle.onShutdown(() => sessions.shutdown());
    lifecycle.onShutdown(() => {
      for (const bang of bangs.values()) bang.controller.abort();
      frames.dispose();
      tails.close();
      usage.stop();
      usageSource.stop();
      quotas.stop();
      for (const reader of readers.values()) reader.stop?.();
    });
    lifecycle.onShutdown(() => hub.close());
    lifecycle.onShutdown(() => tcp.close());
    lifecycle.onShutdown(() => ws.close());
    lifecycle.onShutdown(() => files.close());
    lifecycle.onShutdown(() => lifecycle.unpublish());
    lifecycle.onShutdown(() => {
      held.stop();
      return new Promise(setImmediate);
    });
    usage.start();
    noteLostTurns();
    sessions.recover();
    oplog.event("start");
    if (warmAccount && account.source === UNKNOWN_ACCOUNT.source)
      sessions.commands({ cwd: probeCwd }).catch(report);
    return {
      port: tcp.port,
      wsPort: ws.port,
      wireDir,
      inboxDir: inbox,
      token,
      version: DAEMON_ID,
      sdk: versions.sdk,
      claude: versions.claude,
    };
  }

  async function run() {
    if (!exclusive) await lifecycle.acquire();
    const record = await start();
    await lifecycle.publish(record);
    lifecycle.watch();
    return record;
  }

  return {
    token,
    hub,
    sessions,
    usage,
    limits,
    tails,
    lifecycle,
    state,
    start,
    run,
    stop: (reason) => lifecycle.shutdown(reason),
    account: () => account,
  };
}
