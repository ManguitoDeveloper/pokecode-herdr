/** @import { PokeCode } from "../pokecode.js" */
import { notify, panes } from "herdr";
import { createTypedQueue } from "../../../features/terminal/controllers/typed-queue.js";
import { agentWorking } from "../../../features/terminal/controllers/typed-send.js";
import { readerOf } from "../../../features/terminal/utils/reader/reader.registry.js";
import { harnessOf } from "../../../shared/lib/harness/harness.js";
import { draftOfEntries, queues } from "../../../features/terminal/utils/queue-rules.js";
import { noop } from "../utils/noop.js";
import { createWaitingFile, existing } from "./waiting-file.js";
import { harnessIdAt, identityAt, isLiveTerminal } from "./engine-link.js";
import { touch } from "./frame.js";
import { backOf, forget, joined, load, save, show, shows } from "./waiting-bubbles.js";

const BUBBLE = "queued-";
const NOT_SENT_NOTICE = "Waiting messages were not sent. Their tab has them";
const MOVED_NOTICE = "The chat changed, so the waiting message was not sent";

/** @param {PokeCode} shell */
function factsOf(shell, address) {
  const pane = panes().find((candidate) => candidate.terminal === address);
  if (pane === undefined) return null;
  return {
    status: pane.status,
    session: identityAt(shell, address)?.session ?? null,
    harness: harnessIdAt(shell, address),
    live: isLiveTerminal(shell, address),
  };
}

const REFUSAL_BY_STATUS = {
  working: (harness) => agentWorking(harnessOf(harness).name),
  blocked: (harness) => readerOf(harness).copy.asking,
};

const refusalFor = ({ status, harness }) => REFUSAL_BY_STATUS[status]?.(harness) ?? null;

const keyOf = (shell, address) => identityAt(shell, address)?.session ?? address;

const warn = (body) => notify({ title: "Chat", body, level: "warning" });

/** @param {PokeCode} shell */
function give(shell, address, key, entries, told) {
  const { recovered } = shell.waiting;
  recovered.set(key, joined(recovered.get(key), draftOfEntries(entries)));
  save(shell);
  show(shell, address, key);
  if (!told && !shows(shell, address)) warn(NOT_SENT_NOTICE);
}

/** @param {PokeCode} shell */
function release(shell, address, entry, still) {
  const { text, images, files, context } = entry;
  const deliver = shell.deliverers.get(address);
  const guard = () => {
    if (!still()) throw new Error(MOVED_NOTICE);
  };
  return deliver(
    { op: "send", args: { text, images, files } },
    { ...context, queued: true, guard }
  );
}

/** @param {PokeCode} shell */
export function createWaiting(shell) {
  const queue = createTypedQueue({
    facts: (address) => factsOf(shell, address),
    screen: (address) => shell.route.peek(address),
    release: (address, entry, still) => release(shell, address, entry, still),
    sleep: (ms) => shell.cx.sleep(ms),
    returned: (address, entries, reason, session, message) => {
      if (message !== null) warn(message);
      if (entries.length > 0) give(shell, address, session ?? address, entries, message !== null);
    },
    changed: () => {
      save(shell);
      touch(shell);
    },
  });
  const file = createWaitingFile();
  return {
    queue,
    file,
    recovered: new Map(),
    bubbles: new Map(),
    boxed: new Map(),
    loaded: null,
    io: Promise.resolve(),
  };
}

/** @param {PokeCode} shell */
async function restore(shell, address) {
  await load(shell).catch(noop);
  const key = keyOf(shell, address);
  const { recovered, bubbles } = shell.waiting;
  const bubble = bubbles.get(key);
  if (bubble !== undefined) {
    const list = shell.pending.get(bubble.address) ?? [];
    if (!list.some((entry) => entry.id === bubble.id)) forget(shell, key);
    return;
  }
  const record = recovered.get(key);
  if (record === undefined || !shows(shell, address)) return;
  const images = await existing(record.images);
  if (bubbles.has(key)) return;
  recovered.set(key, { ...record, images });
  show(shell, address, key);
}

/** @param {PokeCode} shell */
export function watchWaiting(shell) {
  if (!shell.ui.open || shell.page !== "chat") return;
  const address = shell.active().terminal?.address;
  if (address !== undefined && queues(harnessIdAt(shell, address)))
    restore(shell, address).catch(noop);
  for (const waiting of shell.waiting.queue.addresses()) shell.waiting.queue.observe(waiting);
}

/** @param {PokeCode} shell */
export function holderFor(shell, address) {
  const { queue } = shell.waiting;
  return {
    holds: () => queue.list(address).length > 0,
    add: (args, context) => queue.add(address, { ...args, context }),
    stop: () => queue.empty(address, "stop"),
    sent: () => queue.resume(address),
  };
}

/** @param {PokeCode} shell */
export function waitingEntries(shell, address) {
  const paused = shell.waiting.queue.notice(address) !== null;
  const why = shell.waiting.queue.why(address);
  return shell.waiting.queue
    .list(address)
    .filter((entry) => !entry.sending)
    .map((entry, index) => ({
      id: `${BUBBLE}${entry.id}`,
      text: entry.text,
      images: entry.images,
      files: entry.files,
      at: entry.at,
      queued: true,
      ...(paused && { paused: true, why }),
      ...(index === 0 && { first: true }),
    }));
}

/** @param {PokeCode} shell */
export function unqueue(shell, itemId) {
  const address = shell.active().terminal?.address;
  if (address === undefined) return;
  shell.waiting.queue.remove(address, Number(itemId.slice(itemId.indexOf(BUBBLE) + BUBBLE.length)));
}

/** @param {PokeCode} shell */
export async function sendNow(shell) {
  const address = shell.active().terminal?.address;
  if (address === undefined) return;
  if (await shell.waiting.queue.sendNow(address)) return;
  const seen = factsOf(shell, address);
  const reason = seen === null ? null : refusalFor(seen);
  if (reason !== null) warn(reason);
}

/** @param {PokeCode} shell */
export function reuse(shell, { text, images, id }) {
  const found = [...shell.waiting.bubbles].find(([, bubble]) => `pending:${bubble.id}` === id);
  if (found === undefined) return shell.sendInbox("insert", text);
  const [key] = found;
  const record = shell.waiting.recovered.get(key);
  return shell.sendInbox("reuse", { ...backOf(shell, key, record), text, images });
}
